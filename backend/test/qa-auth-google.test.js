// QA (2026-12-12, auth-google-redesign): coverage the builders' tests did not reach.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { hashPassword } from '../src/auth/passwords.js';
import { createUser } from '../src/auth/users.js';
import { openDb } from '../src/db/index.js';
import { PASSWORD, client, startTestApp } from './helpers.js';

// docs/api.md › POST /auth/register (retired 2026-12-12): every request answers 410 without reading
// the body, so the email of a soft-deleted account is not revealed and never causes a 500.
test('retired register does not reveal the email of a deleted account', async () => {
  const t = await startTestApp();
  try {
    const user = await createUser(t.db, { email: 'gone@test.local', displayName: 'Gone', password: PASSWORD });
    t.db.prepare("UPDATE users SET status = 'deleted', deleted_at = '2026-01-01' WHERE id = ?").run(user.id);
    const taken = await client(t.base).post('/api/v1/auth/register', { display_name: 'New', email: 'GONE@test.local', password: 'eightchr' });
    const fresh = await client(t.base).post('/api/v1/auth/register', { display_name: 'New', email: 'fresh@test.local', password: 'eightchr' });
    assert.equal(taken.status, 410, JSON.stringify(taken.body));
    assert.deepEqual(taken.body, fresh.body);
    assert.equal(taken.body.error.code, 'EMAIL_SIGNUP_REQUIRED');
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
  } finally { await t.close(); }
});

test('legacy SQLite rebuild keeps every users column byte-for-byte and FK/UNIQUE enforcement', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mbot2-qa-'));
  try {
    const schema = readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8');
    // Pre-004 users table: also without the migration 005 columns.
    const legacy = schema.replace(/password_hash TEXT,\s*google_sub TEXT UNIQUE,/, 'password_hash TEXT NOT NULL,')
      .replace(/\s*email_verified_at TEXT,\s*needs_display_name INTEGER NOT NULL DEFAULT 0 CHECK \(needs_display_name IN \(0, 1\)\),\s*tour_done_at TEXT,/, '');
    assert.doesNotMatch(legacy, /needs_display_name/);
    assert.notEqual(legacy, schema);
    const path = join(dir, 'legacy.db');
    const raw = new DatabaseSync(path);
    raw.exec('PRAGMA foreign_keys = ON;');
    raw.exec(legacy);
    const hash = await hashPassword(PASSWORD);
    const insert = raw.prepare(`INSERT INTO users (id,email,display_name,password_hash,role,is_owner,status,avatar_color,created_at,last_seen_at,deleted_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    insert.run('o', 'Owner@Test.local', 'Owner', hash, 'admin', 1, 'active', '#123456', '2026-01-01', '2026-02-02', null);
    insert.run('d', 'd@test.local', 'D', hash, 'member', 0, 'deleted', '#654321', '2026-01-01', null, '2026-03-03');
    raw.prepare("INSERT INTO suspensions (user_id,kind,reason_code,created_by,created_at) VALUES ('d','ban','spam','o','2026-01-02')").run();
    const before = raw.prepare('SELECT * FROM users ORDER BY id').all().map((row) => ({ ...row }));
    raw.close();

    const db = openDb(path);
    try {
      const after = db.prepare(`SELECT id,email,display_name,password_hash,role,is_owner,status,avatar_color,created_at,last_seen_at,deleted_at
        FROM users ORDER BY id`).all().map((row) => ({ ...row }));
      assert.deepEqual(after, before);
      assert.deepEqual(db.prepare('SELECT google_sub FROM users').all().map((r) => r.google_sub), [null, null]);
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM suspensions').get().n, 1);
      assert.throws(() => db.prepare("INSERT INTO sessions (id,user_id,created_at,last_seen_at,expires_at) VALUES ('s','nobody','x','x','x')").run(), /FOREIGN KEY/);
      // COLLATE NOCASE survives the rebuild.
      assert.throws(() => db.prepare("INSERT INTO users (id,email,display_name,created_at) VALUES ('z','owner@test.local','Z','x')").run(), /UNIQUE/);
    } finally { await db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// QA follow-up (2026-12-12, rule b: link drops password + revokes sessions in one transaction).
import { resolveGoogleAccount } from '../src/auth/googleAccounts.js';
import { createSession } from '../src/auth/sessions.js';

const liveSessions = (db, userId) => db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL').get(userId).n;
const claimsFor = (email, sub = 'g-sub-qa') => ({ sub, email, email_verified: true, name: 'QA' });

test('rule b: GOOGLE_ACCOUNT_MISMATCH keeps the password and every session', async () => {
  const db = openDb();
  try {
    const user = await createUser(db, { email: 'bound@test.local', displayName: 'Bound', password: PASSWORD, googleSub: 'other' });
    await createSession(db, user.id);
    const before = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id).password_hash;
    const result = await resolveGoogleAccount(db, claimsFor('bound@test.local'), { registration: 'open' });
    assert.equal(result.error, 'GOOGLE_ACCOUNT_MISMATCH');
    assert.equal(liveSessions(db, user.id), 1);
    assert.equal(db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id).password_hash, before);
  } finally { await db.close(); }
});

test('rule b: if revoking sessions fails, the link and password drop roll back', async () => {
  const db = openDb();
  try {
    const user = await createUser(db, { email: 'nok@test.local', displayName: 'Nok', password: PASSWORD });
    await createSession(db, user.id);
    const failing = {
      ...db,
      transaction: (fn) => db.transaction(fn),
      prepare(sql) {
        if (/UPDATE sessions SET revoked_at/.test(sql)) return { run: () => Promise.reject(new Error('boom')) };
        return db.prepare(sql);
      },
    };
    await assert.rejects(resolveGoogleAccount(failing, claimsFor('nok@test.local'), { registration: 'open' }), /boom/);
    const row = db.prepare('SELECT google_sub, password_hash FROM users WHERE id = ?').get(user.id);
    assert.equal(row.google_sub, null);
    assert.notEqual(row.password_hash, null);
    assert.equal(liveSessions(db, user.id), 1);
  } finally { await db.close(); }
});
