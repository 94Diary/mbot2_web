// In-memory guest ("trial") sessions: no database row, no user, nothing recorded about the visitor.
import { createHash, randomBytes } from 'node:crypto';
import { parseCookies } from '../http.js';

export const TRIAL_COOKIE = 'trial';
export const TRIAL_TTL_MS = 2 * 60 * 60 * 1000; // counted from creation, never extended
export const TRIAL_MAX_ACTIVE = 1000;

const digest = (token) => createHash('sha256').update(token).digest('hex');

export function createTrialStore({ now = Date.now, ttlMs = TRIAL_TTL_MS, maxActive = TRIAL_MAX_ACTIVE } = {}) {
  const sessions = new Map(); // sha256(token) -> expiresAt (ms)
  const sweep = () => {
    const time = now();
    for (const [key, expiresAt] of sessions) if (expiresAt <= time) sessions.delete(key);
  };
  return {
    create() {
      sweep();
      if (sessions.size >= maxActive) return null;
      const token = randomBytes(32).toString('base64url');
      const expiresAt = now() + ttlMs;
      sessions.set(digest(token), expiresAt);
      return { token, expires_at: new Date(expiresAt).toISOString() };
    },
    find(token) {
      if (typeof token !== 'string' || token.length < 20 || token.length > 128) return null;
      const key = digest(token);
      const expiresAt = sessions.get(key);
      if (expiresAt === undefined) return null;
      if (expiresAt <= now()) { sessions.delete(key); return null; }
      return { expires_at: new Date(expiresAt).toISOString() };
    },
    revoke(token) {
      if (typeof token === 'string') sessions.delete(digest(token));
    },
    size() {
      sweep();
      return sessions.size;
    },
  };
}

export const trialToken = (req) => parseCookies(req.headers.cookie)[TRIAL_COOKIE];

export function trialCookie(token, secure = false) {
  return `${TRIAL_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TRIAL_TTL_MS / 1000}${secure ? '; Secure' : ''}`;
}

export function clearedTrialCookie(secure = false) {
  return `${TRIAL_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

/** After a successful login or sign-up: drop the guest session and clear its cookie (appended, never overwriting sid). */
export function endGuestSession(req, res, trials, secure) {
  if (!req.trial) return;
  trials.revoke(trialToken(req));
  res.append('Set-Cookie', clearedTrialCookie(secure));
}
