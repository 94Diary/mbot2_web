import { Router } from 'express';
import { nowIso, transaction } from '../db/index.js';
import { writeAudit } from '../db/audit.js';
import { getSettings } from '../db/settings.js';
import { HttpError, badRequest, isNonEmptyString } from '../http.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords.js';
import { createAuthRateLimit } from './rateLimit.js';
import { permissionsFor } from './permissions.js';
import { requireLogin, sessionToken } from './middleware.js';
import { clearedCookie, createSession, revokeSession, revokeUserSessions, sessionCookie } from './sessions.js';
import {
  EMAIL_RE, activeSuspension, createUser, findUserByEmail, publicUser, refreshStatus,
} from './users.js';

function validateRegistration(body) {
  const fields = {};
  if (!isNonEmptyString(body.display_name, 40)) fields.display_name = 'ใส่ชื่อที่แสดง 1–40 ตัวอักษร';
  if (typeof body.email !== 'string' || !EMAIL_RE.test(body.email.trim())) fields.email = 'อีเมลไม่ถูกต้อง';
  if (typeof body.password !== 'string' || body.password.length < MIN_PASSWORD_LENGTH || body.password.length > MAX_PASSWORD_LENGTH) {
    fields.password = `รหัสผ่านต้องยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัว`;
  }
  return Object.keys(fields).length ? fields : null;
}

async function suspendedError(db, user) {
  const suspension = (await activeSuspension(db, user.id));
  const error = new HttpError(403, 'SUSPENDED', user.status === 'banned'
    ? 'บัญชีนี้ถูกแบน' : 'บัญชีนี้ถูกระงับชั่วคราว');
  error.extra = {
    kind: suspension?.kind ?? (user.status === 'banned' ? 'ban' : 'suspend'),
    reason: suspension?.reason_code ?? null,
    message_to_user: suspension?.message_to_user ?? '',
    until: suspension?.until ?? null,
  };
  return error;
}

export function createAuthRouter(db, { sessionDays = 7, cookieSecure = false } = {}) {
  const router = Router();
  const rateLimit = createAuthRateLimit();
  // Equalize the expensive password check for unknown accounts.
  const dummyHash = hashPassword('unknown-account-dummy-password');
  const meta = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') ?? null, days: sessionDays });

  router.post('/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    rateLimit([['login-ip', req.ip, 30, 900000],
      ['login-account', typeof email === 'string' ? email.trim().toLowerCase() : '', 10, 900000]], res);
    if (typeof email !== 'string' || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH || email.length > 254) {
      throw badRequest('กรอกอีเมลและรหัสผ่าน');
    }
    const user = (await refreshStatus(db, (await findUserByEmail(db, email))));
    const passwordValid = await verifyPassword(password, user?.password_hash ?? await dummyHash);
    if (!user || !passwordValid) {
      (await writeAudit(db, { action: 'auth.failed', summary: `เข้าสู่ระบบไม่สำเร็จ (${email.slice(0, 80)})`, ip: req.ip }));
      throw new HttpError(401, 'BAD_CREDENTIALS', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
    }
    if (user.status !== 'active') {
      const error = (await suspendedError(db, user));
      return res.status(403).json({ error: { code: error.code, message: error.message, ...error.extra } });
    }
    await revokeSession(db, sessionToken(req));
    const token = (await createSession(db, user.id, meta(req)));
    res.set('Set-Cookie', sessionCookie(token, sessionDays, cookieSecure));
    return res.json({ user: publicUser(user), permissions: permissionsFor(user) });
  });

  router.post('/auth/register', async (req, res) => {
    rateLimit([['register-ip', req.ip, 10, 3600000]], res);
    const body = req.body ?? {};
    const { registration } = (await getSettings(db));
    if (registration === 'closed') throw new HttpError(403, 'REGISTRATION_CLOSED', 'ตอนนี้ปิดรับสมัครสมาชิก');
    const fields = validateRegistration(body);
    if (fields) throw badRequest('ข้อมูลไม่ครบ', fields);
    if ((await findUserByEmail(db, body.email))) throw badRequest('อีเมลนี้มีบัญชีแล้ว', { email: 'อีเมลนี้มีบัญชีแล้ว' });

    const code = typeof body.invite === 'string' ? body.invite.trim() : '';
    const invite = code
      ? (await db.prepare('SELECT * FROM invites WHERE code = ? AND used_at IS NULL AND expires_at > ?').get(code, nowIso()))
      : null;
    if ((registration === 'invite' || code) && !invite) {
      throw badRequest('รหัสเชิญไม่ถูกต้องหรือหมดอายุ', { invite: 'รหัสเชิญไม่ถูกต้องหรือหมดอายุ' });
    }
    const user = await transaction(db, async () => {
      const created = await createUser(db, {
        email: body.email, displayName: body.display_name, password: body.password, role: invite?.role ?? 'member',
      });
      if (invite) {
        const result = await db.prepare('UPDATE invites SET used_at = ?, used_by = ? WHERE code = ? AND used_at IS NULL AND expires_at > ?')
          .run(nowIso(), created.id, invite.code, nowIso());
        if (!result.changes) throw badRequest('รหัสเชิญไม่ถูกต้องหรือหมดอายุ', { invite: 'รหัสเชิญไม่ถูกต้องหรือหมดอายุ' });
      }
      return created;
    });
    (await writeAudit(db, {
      actorId: user.id, action: 'user.register', targetType: 'user', targetId: user.id,
      summary: `สมัครสมาชิก ${user.display_name}${invite ? ' (รหัสเชิญ)' : ''}`, ip: req.ip,
    }));
    await revokeSession(db, sessionToken(req));
    const token = (await createSession(db, user.id, meta(req)));
    res.set('Set-Cookie', sessionCookie(token, sessionDays, cookieSecure));
    return res.status(201).json({ user: publicUser(user), permissions: permissionsFor(user) });
  });

  router.post('/auth/logout', async (req, res) => {
    (await revokeSession(db, sessionToken(req)));
    res.set('Set-Cookie', clearedCookie + (cookieSecure ? '; Secure' : ''));
    res.status(204).end();
  });

  router.get('/me', async (req, res) => {
    res.json({ user: publicUser(req.user), permissions: permissionsFor(req.user) });
  });

  router.post('/me/password', requireLogin, async (req, res) => {
    rateLimit([['password-user', req.user.id, 10, 900000]], res);
    const { current, next } = req.body ?? {};
    if (typeof current !== 'string' || current.length > MAX_PASSWORD_LENGTH || !(await verifyPassword(current, req.user.password_hash))) {
      throw badRequest('รหัสผ่านปัจจุบันไม่ถูกต้อง', { current: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
    }
    if (typeof next !== 'string' || next.length < MIN_PASSWORD_LENGTH || next.length > MAX_PASSWORD_LENGTH) {
      throw badRequest('รหัสผ่านใหม่สั้นเกินไป', { next: `ต้องยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัว` });
    }
    (await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(next), req.user.id));
    (await revokeUserSessions(db, req.user.id));
    const token = (await createSession(db, req.user.id, meta(req)));
    res.set('Set-Cookie', sessionCookie(token, sessionDays, cookieSecure));
    (await writeAudit(db, { actorId: req.user.id, action: 'user.password', targetType: 'user', targetId: req.user.id,
      summary: 'เปลี่ยนรหัสผ่าน (ออกจากระบบเครื่องอื่นแล้ว)', ip: req.ip }));
    res.status(204).end();
  });

  return router;
}
