import { randomUUID } from 'node:crypto';
import { nowIso, transaction } from '../db/index.js';
import { hashPassword } from './passwords.js';

export const AVATAR_COLORS = ['#FF6B1A', '#1B9BD1', '#B6E33C', '#8B7CF6', '#FF5FA2', '#2EC4B6', '#FFD23F', '#E5484D'];
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    role: user.role,
    is_owner: Boolean(user.is_owner),
    status: user.status,
    avatar_color: user.avatar_color,
    created_at: user.created_at,
    last_seen_at: user.last_seen_at,
    has_password: user.password_hash != null,
    email_verified: user.email_verified_at != null,
    needs_display_name: Number(user.needs_display_name) === 1,
    tour_done_at: user.tour_done_at ?? null,
  };
}

export const DISPLAY_NAME_MAX = 40;
export const DISPLAY_NAME_ERROR = 'ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว';
// User decision 2026-12-12: letters and digits, one space between words. Every word starts with a
// letter or digit; Mn/Mc (Thai vowels and tone marks) may only follow one.
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{Mn}\p{Mc}\p{N}]*( [\p{L}\p{N}][\p{L}\p{Mn}\p{Mc}\p{N}]*)*$/u;
const NAME_CHAR_RE = /^[\p{L}\p{Mn}\p{Mc}\p{N}]$/u;
// Invisible characters (Hangul fillers, variation selectors, …) and letters that render as emoji (ℹ).
const HIDDEN_RE = /[\p{Default_Ignorable_Code_Point}\p{Extended_Pictographic}]/u;
const LEADING_MARKS_RE = /(^| )[\p{Mn}\p{Mc}]+/gu;
const collapse = (text) => text.trim().replace(/\s+/g, ' ');
const cutCodePoints = (text, max) => [...text].slice(0, max).join('');

/** The trimmed, space-collapsed name when it follows docs/api.md "PATCH /me", otherwise null. */
export function validateDisplayName(value) {
  if (typeof value !== 'string') return null;
  const name = collapse(value);
  const length = [...name].length;
  if (length < 1 || length > DISPLAY_NAME_MAX || !NAME_RE.test(name) || HIDDEN_RE.test(name)) return null;
  return name;
}

/** Any text → a valid display name, or '' when nothing usable is left. */
export function toDisplayName(raw) {
  const kept = [...String(raw ?? '')].map((ch) => (NAME_CHAR_RE.test(ch) && !HIDDEN_RE.test(ch) ? ch : ' ')).join('');
  const words = collapse(collapse(kept).replace(LEADING_MARKS_RE, '$1'));
  return cutCodePoints(words, DISPLAY_NAME_MAX).trim();
}

/** Prefill for new accounts: the part before `@` as a valid name, or "สมาชิก". */
export function emailLocalPart(email) {
  return toDisplayName(String(email).trim().split('@')[0]) || 'สมาชิก';
}

/** Remembers the first time the console tour was finished or skipped; later calls change nothing. */
export async function markTourDone(db, userId) {
  await db.prepare('UPDATE users SET tour_done_at = ? WHERE id = ? AND tour_done_at IS NULL').run(nowIso(), userId);
  return findUserById(db, userId);
}

export async function updateDisplayName(db, userId, name) {
  await db.prepare('UPDATE users SET display_name = ?, needs_display_name = 0 WHERE id = ?').run(name, userId);
  return findUserById(db, userId);
}

export async function findUserById(db, id) {
  return (await db.prepare('SELECT * FROM users WHERE id = ?').get(id)) ?? null;
}

export async function findUserByEmail(db, email) {
  return (await db.prepare("SELECT * FROM users WHERE lower(email) = lower(?) AND status != 'deleted'").get(String(email).trim())) ?? null;
}

/** Includes deleted rows: emails stay unique across them, so Google sign-in must see them. */
export async function findUserByEmailAnyStatus(db, email) {
  return (await db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(String(email).trim())) ?? null;
}

/** Includes deleted rows. */
export async function findUserByGoogleSub(db, sub) {
  return (await db.prepare('SELECT * FROM users WHERE google_sub = ?').get(String(sub))) ?? null;
}

/**
 * Links a Google subject only when none is set; never overwrites an existing link.
 * keepPassword (rule b1): the email was already verified, so the password stays.
 * Otherwise (rule b2): the email was never verified and may belong to someone else, so the
 * password is dropped and Google's verification is recorded.
 */
export async function linkGoogleSub(db, userId, sub, { keepPassword = false } = {}) {
  const result = keepPassword
    ? await db.prepare('UPDATE users SET google_sub = ? WHERE id = ? AND google_sub IS NULL AND email_verified_at IS NOT NULL')
      .run(String(sub), userId)
    : await db.prepare(`UPDATE users SET google_sub = ?, password_hash = NULL, email_verified_at = ?
      WHERE id = ? AND google_sub IS NULL AND email_verified_at IS NULL`).run(String(sub), nowIso(), userId);
  return Number(result.changes) === 1;
}

/** `password: null` creates an account that can only sign in with Google. */
export async function createUser(db, {
  email, displayName, password = null, googleSub = null, role = 'member', isOwner = false,
  emailVerifiedAt = null, needsDisplayName = false,
}) {
  const user = {
    id: randomUUID(),
    email: email.trim(),
    display_name: displayName.trim(),
    password_hash: password === null ? null : await hashPassword(password),
    google_sub: googleSub,
    role,
    is_owner: isOwner ? 1 : 0,
    avatar_color: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    email_verified_at: emailVerifiedAt,
    needs_display_name: needsDisplayName ? 1 : 0,
    created_at: nowIso(),
  };
  (await db.prepare(`INSERT INTO users (id, email, display_name, password_hash, google_sub, role, is_owner, avatar_color,
    email_verified_at, needs_display_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(user.id, user.email, user.display_name, user.password_hash, user.google_sub,
    user.role, user.is_owner, user.avatar_color, user.email_verified_at, user.needs_display_name, user.created_at));
  return (await findUserById(db, user.id));
}

export async function activeSuspension(db, userId) {
  return (await db.prepare(`SELECT * FROM suspensions WHERE user_id = ? AND lifted_at IS NULL
    ORDER BY id DESC LIMIT 1`).get(userId)) ?? null;
}

/** Lifts a suspension whose `until` has passed; returns the up-to-date user row. */
export async function refreshStatus(db, user) {
  if (!user || !['suspended', 'banned'].includes(user.status)) return user;
  return transaction(db, async () => {
    if (db.kind === 'postgres') await db.prepare('SELECT id FROM users WHERE id = ? FOR UPDATE').get(user.id);
    const current = await findUserById(db, user.id);
    if (!current || !['suspended', 'banned'].includes(current.status)) return current;
    const suspension = (await activeSuspension(db, user.id));
    if (suspension?.until && suspension.until <= nowIso()) {
      (await db.prepare("UPDATE suspensions SET lifted_at = ?, lift_reason = 'หมดเวลาระงับ' WHERE id = ?")
        .run(nowIso(), suspension.id));
      (await db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(user.id));
      return (await findUserById(db, user.id));
    }
    return current;
  });
}

export async function countOwners(db) {
  return (await db.prepare("SELECT COUNT(*) AS n FROM users WHERE is_owner = 1 AND status != 'deleted'").get()).n;
}
