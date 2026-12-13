import { createHash, randomBytes } from 'node:crypto';
import { nowIso } from '../db/index.js';
import { bumpDailyVisit, thaiDay, thaiDayStartIso } from '../db/visits.js';
import { findUserById, refreshStatus } from './users.js';

export const SESSION_COOKIE = 'sid';
const DAY_MS = 24 * 60 * 60 * 1000;

const digest = (token) => createHash('sha256').update(token).digest('hex');

export async function createSession(db, userId, { ip = null, userAgent = null, days = 7 } = {}) {
  const token = randomBytes(32).toString('base64url');
  const now = nowIso();
  (await db.prepare(`INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, ip, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(digest(token), userId, now, now,
    new Date(Date.now() + days * DAY_MS).toISOString(), ip, userAgent));
  return token;
}

/** The active user for a session token, or null (expired, revoked, or user not active). */
export async function userForToken(db, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 128) return null;
  const session = (await db.prepare('SELECT * FROM sessions WHERE id = ? AND revoked_at IS NULL').get(digest(token)));
  if (!session || session.expires_at <= nowIso()) return null;
  const user = (await refreshStatus(db, (await findUserById(db, session.user_id))));
  if (!user || user.status !== 'active') return null;
  const now = nowIso();
  (await db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now, session.id));
  // Seen earlier today (per the row just loaded): only move last_seen_at forward. Otherwise this may be the first sighting
  // of a Thai day: the conditional UPDATE decides, so concurrent requests count once and last_seen_at never moves back.
  const day = thaiDay(now);
  const dayStart = thaiDayStartIso(day);
  const seenToday = user.last_seen_at != null && user.last_seen_at >= dayStart;
  const moved = (await db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)')
    .run(now, user.id, seenToday ? now : dayStart)).changes === 1;
  if (moved && !seenToday) {
    try {
      await bumpDailyVisit(db, 'members', day);
    } catch (error) {
      console.error('Visit count failed:', error?.code || error?.name); // a lost count must never break authentication
    }
  }
  return user;
}

export async function revokeSession(db, token) {
  if (typeof token !== 'string') return;
  (await db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(nowIso(), digest(token)));
}

export async function revokeUserSessions(db, userId) {
  (await db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(nowIso(), userId));
}

export function sessionCookie(token, days, secure = false) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${secure ? '; Secure' : ''}`;
}

export const clearedCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
