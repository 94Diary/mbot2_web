// POST /auth/signup/send-code, /verify-code, /complete (docs/api.md "สมัครด้วยอีเมล").
// The 6-digit code and signup_token never reach a log, the audit log or a URL.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Router } from 'express';
import { nowIso, transaction } from '../db/index.js';
import { bumpDailyVisit } from '../db/visits.js';
import { writeAudit } from '../db/audit.js';
import { getSettings } from '../db/settings.js';
import { HttpError, badRequest } from '../http.js';
import { sessionToken } from './middleware.js';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords.js';
import { permissionsFor } from './permissions.js';
import { createSession, revokeSession, sessionCookie } from './sessions.js';
import { endGuestSession } from './trials.js';
import { codeMail, existingAccountMail } from './signupMail.js';
import {
  deleteSignup, deleteSignupByToken, deleteStaleSignups, findSignup, findSignupByToken, markVerified,
  reserveAttempt, upsertSignup,
} from './signups.js';
import { EMAIL_RE, createUser, emailLocalPart, findUserByEmailAnyStatus, publicUser } from './users.js';

const HOUR_MS = 3600000;
const CODE_TTL_MS = 600000;
const RESEND_MS = 60000;
const TOKEN_TTL_MS = 30 * 60000;
const STALE_MS = 24 * HOUR_MS;
const MAX_ATTEMPTS = 5;

const at = (ms) => new Date(ms).toISOString();
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const newCode = () => String(randomInt(0, 1000000)).padStart(6, '0');
const emailKey = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

// Characters that make the mailer parse a display name or a list of recipients, so the code
// would reach a different mailbox than the email the account is created with.
const ADDRESS_SYNTAX_RE = /[<>,;:"()[\]\\\s]/;

/** Lower-cased email, or a VALIDATION error naming the field. */
function readEmail(value) {
  const email = emailKey(value);
  if (typeof value !== 'string' || email.length > 254 || !EMAIL_RE.test(email) || ADDRESS_SYNTAX_RE.test(email)) {
    throw badRequest('อีเมลไม่ถูกต้อง', { email: 'อีเมลไม่ถูกต้อง' });
  }
  return email;
}

/** An error whose JSON carries extra keys next to code/message (retry_after_s, attempts_left). */
function signupError(status, code, message, extra = {}) {
  return Object.assign(new HttpError(status, code, message), { extra });
}

const isUniqueViolation = (error) => error?.code === '23505' ||
  (error?.code === 'ERR_SQLITE_ERROR' && (Number(error.errcode) & 0xff) === 19);

const closed = () => new HttpError(403, 'REGISTRATION_CLOSED', 'ตอนนี้ปิดรับสมัครสมาชิก');
const attemptsExceeded = () => new HttpError(400, 'CODE_ATTEMPTS_EXCEEDED', 'ใส่รหัสผิดครบ 5 ครั้งแล้ว กดส่งรหัสอีกครั้ง');
const tokenInvalid = () => new HttpError(400, 'SIGNUP_TOKEN_INVALID', 'ขั้นตอนสมัครหมดอายุ เริ่มใหม่อีกครั้ง');
const emailTaken = () => new HttpError(409, 'EMAIL_TAKEN', 'อีเมลนี้มีบัญชีแล้ว ไปที่หน้าเข้าสู่ระบบ');

export function createSignupRouter(db, { mailer, rateLimit, sessionDays, cookieSecure, trials }) {
  const router = Router();
  // Compared against when no row exists so a missing row costs about the same time.
  const dummyHash = hashPassword(randomBytes(32).toString('base64url'));

  // Error responses here may carry extra keys, so they are answered locally.
  const handle = (fn) => async (req, res) => {
    try {
      return await fn(req, res);
    } catch (error) {
      if (!error?.extra) throw error;
      return res.status(error.status).json({ error: { code: error.code, message: error.message, ...error.extra } });
    }
  };

  router.post('/auth/signup/send-code', handle(async (req, res) => {
    const body = req.body ?? {};
    rateLimit([['signup-send-ip', req.ip, 10, HOUR_MS], ['signup-send-email', emailKey(body.email), 5, HOUR_MS],
      ['signup-send-all', 'all', 300, 24 * HOUR_MS]], res);
    const settings = await getSettings(db);
    if (settings.registration !== 'open') throw closed();
    if (!mailer) {
      throw new HttpError(503, 'EMAIL_NOT_CONFIGURED', 'เว็บนี้ยังไม่ได้ตั้งค่าการส่งอีเมล สมัครด้วย Google หรือติดต่อผู้ดูแล');
    }
    const email = readEmail(body.email);
    const tooSoon = (sentAt) => {
      const wait = Math.min(60, Math.max(1, Math.ceil((Date.parse(sentAt) + RESEND_MS - Date.now()) / 1000)));
      res.set('Retry-After', String(wait));
      return signupError(429, 'RESEND_TOO_SOON', `ขอรหัสใหม่ได้อีกครั้งใน ${wait} วินาที`, { retry_after_s: wait });
    };
    const existingRow = await findSignup(db, email);
    if (existingRow && Date.now() - Date.parse(existingRow.sent_at) < RESEND_MS) throw tooSoon(existingRow.sent_at);

    // Existing accounts get a row with a code nobody receives, so both paths look the same.
    const hasAccount = Boolean(await findUserByEmailAnyStatus(db, email));
    const code = newCode();
    const now = Date.now();
    const sentAt = at(now);
    const written = await upsertSignup(db, {
      email, codeHash: await hashPassword(code), sentAt, expiresAt: at(now + CODE_TTL_MS), cooldownBefore: at(now - RESEND_MS),
    });
    if (!written) throw tooSoon((await findSignup(db, email))?.sent_at ?? sentAt);

    const site = settings.title;
    const message = hasAccount ? existingAccountMail({ site }) : codeMail({ site, code });
    try {
      await mailer.send({ to: email, ...message });
    } catch (error) {
      await deleteSignup(db, email, sentAt);
      // Only the error class/code: SMTP messages may echo addresses.
      console.error('Sign-up email failed:', error?.code || error?.name || 'Error');
      throw new HttpError(502, 'EMAIL_SEND_FAILED', 'ส่งอีเมลไม่สำเร็จ ลองใหม่อีกครั้งในอีกสักครู่');
    }
    await deleteStaleSignups(db, at(Date.now() - STALE_MS));
    return res.json({ email, expires_in_s: CODE_TTL_MS / 1000, resend_after_s: RESEND_MS / 1000 });
  }));

  router.post('/auth/signup/verify-code', handle(async (req, res) => {
    const body = req.body ?? {};
    rateLimit([['signup-verify-ip', req.ip, 30, 900000], ['signup-verify-email', emailKey(body.email), 15, 900000]], res);
    const email = readEmail(body.email);
    const code = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : '';
    if (!/^[0-9]{6}$/.test(code)) throw badRequest('ใส่รหัส 6 หลัก', { code: 'ใส่รหัส 6 หลัก' });

    if (!(await reserveAttempt(db, email, nowIso()))) {
      const row = await findSignup(db, email);
      if (!row) await verifyPassword(code, await dummyHash);
      if (!row || row.expires_at <= nowIso()) throw new HttpError(400, 'CODE_EXPIRED', 'รหัสหมดอายุแล้ว กดส่งรหัสอีกครั้ง');
      throw attemptsExceeded();
    }
    const row = await findSignup(db, email);
    if (!row || !(await verifyPassword(code, row.code_hash))) {
      const attempts = row?.attempts ?? MAX_ATTEMPTS;
      if (attempts >= MAX_ATTEMPTS) throw attemptsExceeded();
      const left = MAX_ATTEMPTS - attempts;
      const message = `รหัสไม่ถูกต้อง เหลือโอกาสอีก ${left} ครั้ง`;
      throw signupError(400, 'INVALID_CODE', message, { attempts_left: left, fields: { code: message } });
    }
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const expiresAt = at(now + TOKEN_TTL_MS);
    await markVerified(db, email, { tokenHash: sha256(token), verifiedAt: at(now), tokenExpiresAt: expiresAt });
    return res.json({ signup_token: token, expires_at: expiresAt });
  }));

  router.post('/auth/signup/complete', async (req, res) => {
    rateLimit([['signup-complete-ip', req.ip, 10, HOUR_MS]], res);
    if ((await getSettings(db)).registration !== 'open') throw closed();
    const { signup_token: token, password } = req.body ?? {};
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      throw badRequest('รหัสผ่านสั้นเกินไป', { password: `รหัสผ่านต้องยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัว` });
    }
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw tokenInvalid();
    const tokenHash = sha256(token);
    const row = await findSignupByToken(db, tokenHash);
    if (!row || !row.token_expires_at || row.token_expires_at <= nowIso()) throw tokenInvalid();

    let user;
    try {
      user = await transaction(db, async () => {
        if (await findUserByEmailAnyStatus(db, row.email)) {
          await deleteSignup(db, row.email, row.sent_at);
          return null;
        }
        if ((await deleteSignupByToken(db, tokenHash, nowIso())) !== 1) throw tokenInvalid();
        return createUser(db, {
          email: row.email, displayName: emailLocalPart(row.email), password,
          emailVerifiedAt: nowIso(), needsDisplayName: true,
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw emailTaken();
      throw error;
    }
    if (!user) throw emailTaken();

    await writeAudit(db, {
      actorId: user.id, action: 'user.register', targetType: 'user', targetId: user.id,
      summary: `สมัครสมาชิก ${user.display_name} (อีเมล)`, ip: req.ip, userAgent: req.get('user-agent') ?? null,
    });
    await revokeSession(db, sessionToken(req));
    const session = await createSession(db, user.id, { ip: req.ip, userAgent: req.get('user-agent') ?? null, days: sessionDays });
    res.append('Set-Cookie', sessionCookie(session, sessionDays, cookieSecure));
    if (req.trial) {
      // A sign-up while a guest session is still alive counts as a conversion; the count never blocks the sign-up.
      await bumpDailyVisit(db, 'trial_signups').catch((error) => console.error('Trial signup count failed:', error?.code || error?.name));
      endGuestSession(req, res, trials, cookieSecure);
    }
    return res.status(201).json({ user: publicUser(user), permissions: permissionsFor(user) });
  });

  return router;
}
