import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openDb, readPage, transaction } from '../src/db/index.js';
import { assertSchemaCurrent } from '../src/db/postgres.js';
import { getSettings, setSettings, validateSettings } from '../src/db/settings.js';
import { writeAudit } from '../src/db/audit.js';
import { hashPassword } from '../src/auth/passwords.js';
import { PASSWORD, client, startTestApp } from './helpers.js';

test('settings start with defaults and persist patches', async () => {
  const db = openDb();
  const defaults = await getSettings(db);
  assert.equal(defaults.title, 'mBot2 Maze Ops');
  assert.equal(defaults.registration, 'open');
  assert.deepEqual(validateSettings({ registration: 'invite' }), { registration: 'ค่าไม่ถูกต้อง' });
  assert.equal(validateSettings({ registration: 'closed' }), null);
  assert.equal(defaults.maintenance, false);
  assert.equal(defaults.noindex, true);
  assert.equal(validateSettings({ contact_email: 'bad' }).contact_email, 'ค่าไม่ถูกต้อง');
  assert.equal(validateSettings({ log_retention_days: 10 }).log_retention_days, 'ค่าไม่ถูกต้อง');
  assert.equal(validateSettings({ contact_email: '', log_retention_days: 365 }), null);
  await setSettings(db, { maintenance: true, registration: 'open' });
  assert.equal((await getSettings(db)).maintenance, true);
  assert.equal((await getSettings(db)).registration, 'open');
  assert.deepEqual(validateSettings({ registration: 'maybe', nope: 1 }), { registration: 'ค่าไม่ถูกต้อง', nope: 'ไม่รู้จักค่านี้' });
});

test('audit log is append-only and never stores secrets', async () => {
  const db = openDb();
  await writeAudit(db, { action: 'user.create', summary: 'x', after: { email: 'a@b.c', password_hash: 'h' } });
  assert.deepEqual(JSON.parse(db.prepare('SELECT after FROM audit_log').get().after), { email: 'a@b.c' });
  assert.throws(() => db.exec("UPDATE audit_log SET summary = 'y'"), /append-only/);
  assert.throws(() => db.exec('DELETE FROM audit_log'), /append-only/);
});

test('pager accepts only 10/20/30/50 per page', () => {
  assert.deepEqual(readPage({}), { page: 1, pageSize: 10, offset: 0 });
  assert.deepEqual(readPage({ page: '3', page_size: '20' }), { page: 3, pageSize: 20, offset: 40 });
  assert.equal(readPage({ page_size: '15' }), null);
  assert.equal(readPage({ page: '0' }), null);
});

test('SQLite transactions serialize across awaits and hide uncommitted writes', async () => {
  const db = openDb();
  const first = transaction(db, async () => {
    db.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?)').run('a', '1');
    await new Promise(resolve => setTimeout(resolve, 10));
    throw new Error('rollback');
  });
  const rejected = assert.rejects(first, /rollback/);
  const outsideRead = db.prepare('SELECT * FROM site_settings WHERE key = ?').get('a');
  const second = transaction(db, async () => {
    await db.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?)').run('b', '2');
  });
  await rejected;
  assert.equal(await outsideRead, undefined);
  await second;
  assert.equal(db.prepare('SELECT value FROM site_settings WHERE key = ?').get('b').value, '2');
  db.close();
});

const SCHEMA = readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8');
// schema.sql as it was before migration 005: no email_verified_at, needs_display_name or email_signups.
const PRE_005_SCHEMA = SCHEMA
  .replace(/\s*email_verified_at TEXT,/, '')
  .replace(/\s*needs_display_name INTEGER NOT NULL DEFAULT 0 CHECK \(needs_display_name IN \(0, 1\)\),/, '')
  .replace(/CREATE TABLE IF NOT EXISTS email_signups \([\s\S]*?\n\);/, '')
  .replace(/CREATE INDEX IF NOT EXISTS email_signups_sent_at[^;]*;/, '');
// schema.sql as it was before migration 004: password_hash NOT NULL and no google_sub.
const LEGACY_SCHEMA = PRE_005_SCHEMA.replace(/password_hash TEXT,\s*google_sub TEXT UNIQUE,/, 'password_hash TEXT NOT NULL,');

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'mbot2-db-test-'));
  return Promise.resolve(fn(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

test('legacy SQLite users table is rebuilt without losing rows', () => withTempDir(async (dir) => {
  assert.match(LEGACY_SCHEMA, /password_hash TEXT NOT NULL,/);
  assert.doesNotMatch(LEGACY_SCHEMA, /google_sub/);
  const path = join(dir, 'legacy.db');
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(LEGACY_SCHEMA);
  raw.prepare('INSERT INTO users (id,email,display_name,password_hash,created_at) VALUES (?,?,?,?,?)')
    .run('u1', 'old@test.local', 'Old', await hashPassword(PASSWORD), '2026-01-01');
  raw.prepare('INSERT INTO sessions (id,user_id,created_at,last_seen_at,expires_at) VALUES (?,?,?,?,?)')
    .run('s1', 'u1', '2026-01-01', '2026-01-01', '2999-01-01');
  raw.prepare('INSERT INTO missions (user_id,world,robot_count,result,started_at,ended_at,duration_s) VALUES (?,?,?,?,?,?,?)')
    .run('u1', 'maze', 1, 'ok', '2026-01-01', '2026-01-01', 1);
  raw.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?)').run('registration', JSON.stringify('invite'));
  raw.close();

  const db = openDb(path);
  const t = await startTestApp({ db });
  try {
    const columns = Object.fromEntries(db.prepare('PRAGMA table_info(users)').all().map((c) => [c.name, c]));
    assert.equal(columns.password_hash.notnull, 0);
    assert.ok(columns.google_sub);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
    assert.equal(db.prepare('SELECT email FROM users').get().email, 'old@test.local');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM missions').get().n, 1);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.equal(db.prepare("SELECT value FROM site_settings WHERE key = 'registration'").get().value, '"open"');
    assert.equal((await client(t.base).login('old@test.local')).status, 200);
  } finally {
    await t.close();
    await db.close();
  }
}));

test('pre-004 database rebuild also gets 005 columns', () => withTempDir(async (dir) => {
  assert.doesNotMatch(LEGACY_SCHEMA, /needs_display_name|email_verified_at|email_signups/);
  const path = join(dir, 'legacy.db');
  const raw = new DatabaseSync(path);
  raw.exec(LEGACY_SCHEMA);
  raw.prepare('INSERT INTO users (id,email,display_name,password_hash,created_at) VALUES (?,?,?,?,?)')
    .run('u1', 'old@test.local', 'Old', 'hash', '2026-01-01');
  raw.close();
  const db = openDb(path);
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
    assert.ok(columns.has('email_verified_at'));
    assert.ok(columns.has('needs_display_name'));
    const user = db.prepare('SELECT * FROM users').get();
    assert.equal(user.needs_display_name, 0);
    assert.equal(user.email_verified_at, null);
    assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'email_signups'").get());
  } finally { await db.close(); }
}));

test('legacy SQLite users get email_verified_at and needs_display_name = 0', () => withTempDir(async (dir) => {
  assert.match(PRE_005_SCHEMA, /google_sub TEXT UNIQUE/);
  assert.doesNotMatch(PRE_005_SCHEMA, /needs_display_name|email_verified_at|email_signups/);
  const path = join(dir, 'pre005.db');
  const raw = new DatabaseSync(path);
  raw.exec(PRE_005_SCHEMA);
  raw.prepare('INSERT INTO users (id,email,display_name,password_hash,created_at) VALUES (?,?,?,?,?)')
    .run('u1', 'old@test.local', 'Old', 'hash', '2026-01-01');
  raw.close();
  const db = openDb(path);
  try {
    const columns = Object.fromEntries(db.prepare('PRAGMA table_info(users)').all().map((c) => [c.name, c]));
    assert.ok(columns.email_verified_at);
    assert.equal(columns.needs_display_name.notnull, 1);
    const user = db.prepare('SELECT * FROM users').get();
    assert.equal(user.needs_display_name, 0);
    assert.equal(user.email_verified_at, null);
    assert.throws(() => db.prepare('UPDATE users SET needs_display_name = 2').run(), /CHECK/);
    const signupColumns = db.prepare('PRAGMA table_info(email_signups)').all().map((c) => c.name);
    assert.deepEqual(signupColumns, ['email', 'code_hash', 'sent_at', 'expires_at', 'attempts', 'verified_at', 'token_hash', 'token_expires_at']);
  } finally { await db.close(); }
}));

test('email_signups attempts is limited to 0..5', () => {
  const db = openDb();
  const insert = db.prepare('INSERT INTO email_signups (email, code_hash, sent_at, expires_at) VALUES (?, ?, ?, ?)');
  insert.run('a@test.local', 'scrypt$x$y', '2026-01-01T00:00:00.000Z', '2026-01-01T00:10:00.000Z');
  assert.equal(db.prepare('SELECT attempts FROM email_signups').get().attempts, 0);
  db.prepare('UPDATE email_signups SET attempts = 5').run();
  assert.throws(() => db.prepare('UPDATE email_signups SET attempts = 6').run(), /CHECK/);
  assert.throws(() => db.prepare('UPDATE email_signups SET attempts = -1').run(), /CHECK/);
  // token_hash is unique but many rows may still wait for verification (null).
  insert.run('b@test.local', 'scrypt$x$y', '2026-01-01T00:00:00.000Z', '2026-01-01T00:10:00.000Z');
  db.prepare("UPDATE email_signups SET token_hash = 'h1' WHERE email = 'a@test.local'").run();
  assert.throws(() => db.prepare("UPDATE email_signups SET token_hash = 'h1' WHERE email = 'b@test.local'").run(), /UNIQUE/);
});

test('opening a current database twice does not rebuild users', () => withTempDir(async (dir) => {
  const path = join(dir, 'current.db');
  const first = openDb(path);
  first.prepare('INSERT INTO users (id,email,display_name,password_hash,created_at) VALUES (?,?,?,?,?)')
    .run('u1', 'a@test.local', 'A', 'hash', '2026-01-01');
  // A stale invite value is only rewritten by the one-time rebuild.
  await setSettings(first, { registration: 'invite' });
  await first.close();
  const second = openDb(path);
  try {
    assert.equal(second.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
    assert.equal((await getSettings(second)).registration, 'invite');
    assert.equal(second.prepare('PRAGMA table_info(users)').all().find((c) => c.name === 'password_hash').notnull, 0);
  } finally { await second.close(); }
}));

test('google_sub is unique but allows many nulls', () => {
  const db = openDb();
  const insert = db.prepare('INSERT INTO users (id,email,display_name,password_hash,google_sub,created_at) VALUES (?,?,?,?,?,?)');
  insert.run('a', 'a@test.local', 'A', null, null, '2026-01-01');
  insert.run('b', 'b@test.local', 'B', null, null, '2026-01-01');
  insert.run('c', 'c@test.local', 'C', null, 'sub-1', '2026-01-01');
  assert.throws(() => insert.run('d', 'd@test.local', 'D', null, 'sub-1', '2026-01-01'), /UNIQUE/);
});

test('assertSchemaCurrent checks only Postgres', async () => {
  await assertSchemaCurrent({ kind: 'sqlite' });
  await assert.rejects(assertSchemaCurrent({ kind: 'postgres', query: async () => ({ rows: [] }) }), /migration 004/);
  let seen;
  await assertSchemaCurrent({ kind: 'postgres', query: async (sql, params) => { seen = { sql, params }; return { rows: [{ column_name: 'google_sub' }] }; } });
  assert.match(seen.sql, /information_schema\.columns/);
  assert.match(seen.sql, /current_schema\(\)/);
});

test('assertSchemaCurrent reports migration 005', async () => {
  const before005 = { kind: 'postgres', query: async (sql, params = []) => ({
    rows: JSON.stringify([sql, params]).includes('google_sub') ? [{ column_name: 'google_sub' }] : [],
  }) };
  await assert.rejects(assertSchemaCurrent(before005),
    { message: 'ฐานข้อมูล Supabase ยังไม่มีส่วนของการสมัครด้วยอีเมล: ต้องรัน migration 005 ก่อน (backend/migrations/postgres/005_email_signup.sql)' });
  // Only email_signups.token_hash missing still counts as 005 not applied.
  const partial = { kind: 'postgres', query: async (sql, params = []) => ({
    rows: JSON.stringify([sql, params]).includes('token_hash') ? [] : [{ column_name: 'x' }],
  }) };
  await assert.rejects(assertSchemaCurrent(partial), /migration 005/);
  // 004 is reported first when both are missing.
  await assert.rejects(assertSchemaCurrent({ kind: 'postgres', query: async () => ({ rows: [] }) }), /migration 004/);
});
