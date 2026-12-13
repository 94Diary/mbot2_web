import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { writeAudit } from '../db/audit.js';
import { getSettings } from '../db/settings.js';
import { bumpDailyVisit } from '../db/visits.js';
import { HttpError, badRequest } from '../http.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords.js';
import { createGoogleRouter } from './googleRoutes.js';
import { createSignupRouter } from './signupRoutes.js';
import { createAuthRateLimit } from './rateLimit.js';
import { permissionsFor } from './permissions.js';
import { requireLogin, sessionToken } from './middleware.js';
import { clearedTrialCookie, endGuestSession, trialCookie, trialToken } from './trials.js';
import { clearedCookie, createSession, revokeSession, revokeUserSessions, sessionCookie } from './sessions.js';
import {
  DISPLAY_NAME_ERROR, activeSuspension, findUserByEmail, markTourDone, publicUser, refreshStatus, updateDisplayName, validateDisplayName,
} from './users.js';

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

export function createAuthRouter(db, { sessionDays = 7, cookieSecure = false, googleClient = null, mailer = null, trials } = {}) {
  const router = Router();
  const rateLimit = createAuthRateLimit();
  // Equalize the expensive password check for unknown and password-less accounts.
  // The result of this comparison is always discarded.
  const dummyHash = hashPassword(randomBytes(32).toString('base64url'));
  const meta = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') ?? null, days: sessionDays });

  router.post('/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    rateLimit([['login-ip', req.ip, 30, 900000],
      ['login-account', typeof email === 'string' ? email.trim().toLowerCase() : '', 10, 900000]], res);
    if (typeof email !== 'string' || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH || email.length > 254) {
      throw badRequest('กรอกอีเมลและรหัสผ่าน');
    }
    const user = (await refreshStatus(db, (await findUserByEmail(db, email))));
    let passwordValid = false;
    if (user?.password_hash) passwordValid = await verifyPassword(password, user.password_hash);
    else await verifyPassword(password, await dummyHash);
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
    res.append('Set-Cookie', sessionCookie(token, sessionDays, cookieSecure));
    endGuestSession(req, res, trials, cookieSecure);
    return res.json({ user: publicUser(user), permissions: permissionsFor(user) });
  });

  // Guest session (docs/api.md "ลองใช้แบบ guest"): memory only, no user row, nothing audited.
  router.post('/auth/trial', async (req, res) => {
    if (req.user) throw new HttpError(409, 'CONFLICT', 'ออกจากระบบก่อนจึงจะลองใช้แบบ guest ได้');
    if (req.trial) return res.json({ user: null, permissions: [], trial: req.trial });
    if ((await getSettings(db)).maintenance) throw new HttpError(503, 'MAINTENANCE', 'เว็บปิดปรับปรุงชั่วคราว');
    rateLimit([['trial-ip', req.ip, 5, 3600000]], res);
    const made = trials.create();
    if (!made) {
      res.set('Retry-After', '60');
      throw new HttpError(429, 'RATE_LIMITED', 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่');
    }
    try {
      await bumpDailyVisit(db, 'trials');
    } catch (error) {
      trials.revoke(made.token);
      throw error;
    }
    res.append('Set-Cookie', trialCookie(made.token, cookieSecure));
    return res.status(201).json({ user: null, permissions: [], trial: { expires_at: made.expires_at } });
  });

  router.delete('/auth/trial', (req, res) => {
    trials.revoke(trialToken(req));
    res.set('Set-Cookie', clearedTrialCookie(cookieSecure));
    res.status(204).end();
  });

  // Retired 2026-12-12: accounts are created only after proving the email (/auth/signup/*) or via Google.
  // The body is never read, so this cannot tell whether an email has an account. Invites stay untouched.
  router.post('/auth/register', (req, res) => {
    rateLimit([['register-ip', req.ip, 10, 3600000]], res);
    throw new HttpError(410, 'EMAIL_SIGNUP_REQUIRED', 'สมัครด้วยรหัสยืนยันทางอีเมลที่หน้าสมัครสมาชิก');
  });

  router.post('/auth/logout', async (req, res) => {
    (await revokeSession(db, sessionToken(req)));
    res.set('Set-Cookie', clearedCookie + (cookieSecure ? '; Secure' : ''));
    res.status(204).end();
  });

  router.get('/me', async (req, res) => {
    res.json({ user: publicUser(req.user), permissions: permissionsFor(req.user), trial: req.trial ?? null });
  });

  // Only display_name; other fields in the body are ignored.
  router.patch('/me', requireLogin, async (req, res) => {
    rateLimit([['profile-user', req.user.id, 20, 900000]], res);
    const name = validateDisplayName(req.body?.display_name);
    if (name === null) throw badRequest(DISPLAY_NAME_ERROR, { display_name: DISPLAY_NAME_ERROR });
    const user = await updateDisplayName(db, req.user.id, name);
    await writeAudit(db, {
      actorId: user.id, action: 'user.profile', targetType: 'user', targetId: user.id,
      summary: `ตั้งชื่อที่แสดงเป็น ${name}`, before: { display_name: req.user.display_name }, after: { display_name: name },
      ip: req.ip, userAgent: req.get('user-agent') ?? null,
    });
    res.json({ user: publicUser(user), permissions: permissionsFor(user) });
  });

  router.post('/me/tour/done', requireLogin, async (req, res) => {
    rateLimit([['tour-user', req.user.id, 20, 900000]], res);
    const user = await markTourDone(db, req.user.id);
    res.json({ user: publicUser(user), permissions: permissionsFor(user) });
  });

  router.post('/me/password', requireLogin, async (req, res) => {
    rateLimit([['password-user', req.user.id, 10, 900000]], res);
    if (req.user.password_hash == null) {
      throw new HttpError(409, 'NO_PASSWORD', 'บัญชีนี้เข้าสู่ระบบด้วย Google จึงยังไม่มีรหัสผ่านให้เปลี่ยน');
    }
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

  router.use(createGoogleRouter(db, { googleClient, rateLimit, sessionDays, cookieSecure, trials }));
  router.use(createSignupRouter(db, { mailer, rateLimit, sessionDays, cookieSecure, trials }));

  return router;
}
