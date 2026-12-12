// QA (T10, 2026-12-12): extra checks for email sign-up + PATCH /me. Never touches the network.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBackup } from '../src/system/backups.js';
import { client, codeFrom, fakeMailer, loggedIn, makeUser, setSettings, startTestApp } from './helpers.js';

const SEND = '/api/v1/auth/signup/send-code';
const VERIFY = '/api/v1/auth/signup/verify-code';
const COMPLETE = '/api/v1/auth/signup/complete';

async function fixture(fn) {
  const mailer = fakeMailer();
  const t = await startTestApp({ mailer });
  try { await fn({ ...t, mailer }); } finally { await t.close(); }
}

async function tokenFor(t, email) {
  const c = client(t.base);
  assert.equal((await c.post(SEND, { email })).status, 200);
  const res = await c.post(VERIFY, { email, code: codeFrom(t.mailer.sent.at(-1)) });
  assert.equal(res.status, 200);
  return res.body.signup_token;
}

// nodemailer parses "name<addr>" and "a,b@x" as address lists, so the code goes to a different
// inbox than the email the account is created with (checked offline with jsonTransport:
// "victim<attacker@evil.co>" -> envelope attacker@evil.co, "a,b@evil.co" -> b@evil.co).
test('send-code refuses addresses that the mailer would deliver somewhere else', () => fixture(async (t) => {
  for (const email of ['teacher<attacker@evil.co>', 'a,attacker@evil.co', 'x;attacker@evil.co']) {
    const res = await client(t.base).post(SEND, { email });
    assert.equal(res.status, 400, email);
    assert.equal(res.body.error.code, 'VALIDATION', email);
  }
  assert.equal(t.mailer.sent.length, 0);
}));

test('complete ignores role, is_owner, email and display_name in the body', () => fixture(async (t) => {
  const token = await tokenFor(t, 'plain@example.com');
  const res = await client(t.base).post(COMPLETE, {
    signup_token: token, password: 'maze-runner-8', role: 'admin', is_owner: true, email: 'other@example.com',
    display_name: 'Boss', email_verified_at: null, needs_display_name: false, status: 'active',
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'member');
  assert.equal(res.body.user.is_owner, false);
  assert.equal(res.body.user.email, 'plain@example.com');
  assert.equal(res.body.user.display_name, 'plain');
  assert.equal(res.body.user.needs_display_name, true);
  assert.equal(res.body.permissions.includes('admin.access'), false);
}));

test('a token used by two parallel completes creates exactly one account', () => fixture(async (t) => {
  const token = await tokenFor(t, 'race@example.com');
  const results = await Promise.all([1, 2, 3].map(() => client(t.base).post(COMPLETE, { signup_token: token, password: 'maze-runner-8' })));
  const statuses = results.map((r) => r.status).sort();
  assert.equal(statuses.filter((s) => s === 201).length, 1, JSON.stringify(statuses));
  assert.equal((await t.db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'race@example.com'").get()).n, 1);
}));

test('parallel send-code for one email sends one email', () => fixture(async (t) => {
  const results = await Promise.all([1, 2, 3].map(() => client(t.base).post(SEND, { email: 'twice@example.com' })));
  assert.equal(results.filter((r) => r.status === 200).length, 1, JSON.stringify(results.map((r) => r.status)));
  assert.equal(t.mailer.sent.length, 1);
}));

test('PATCH /me only changes display_name', () => fixture(async (t) => {
  const user = await makeUser(t.db, 'patcher');
  const c = await loggedIn(t.base, user);
  const res = await c.patch('/api/v1/me', {
    display_name: 'ใหม่', role: 'admin', is_owner: true, email: 'x@evil.co', status: 'banned', avatar_color: '#000000',
  });
  assert.equal(res.status, 200);
  const row = await t.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  assert.equal(row.display_name, 'ใหม่');
  assert.equal(row.role, 'member');
  assert.equal(row.is_owner, 0);
  assert.equal(row.email, 'patcher@test.local');
  assert.equal(row.status, 'active');
  assert.equal(row.avatar_color, user.avatar_color);
}));

test('POST /auth/register is 410 for every body and every setting', () => fixture(async (t) => {
  await makeUser(t.db, 'taken');
  const shapes = [];
  for (const body of [
    {}, { email: 'taken@test.local', password: 'x', display_name: 'a' },
    { email: 'new@test.local', password: 'long-enough-1', display_name: 'a', invite: 'ABC' }, { email: 42 },
  ]) {
    const res = await client(t.base).post('/api/v1/auth/register', body);
    shapes.push({ status: res.status, body: res.body });
  }
  await setSettings(t.db, { registration: 'closed' });
  const closed = await client(t.base).post('/api/v1/auth/register', { email: 'taken@test.local' });
  shapes.push({ status: closed.status, body: closed.body });
  for (const shape of shapes) assert.deepEqual(shape, shapes[0]);
  assert.equal(shapes[0].status, 410);
  assert.equal(shapes[0].body.error.code, 'EMAIL_SIGNUP_REQUIRED');
  assert.equal((await t.db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'new@test.local'").get()).n, 0);
}));

// spec "ข้อมูล": email_signups ไม่อยู่ในไฟล์สำรอง (ข้อมูลชั่วคราว, อีเมลของคนที่ไม่ได้เป็นสมาชิก)
test('SQLite backup file does not carry pending sign-ups', () => fixture(async (t) => {
  assert.equal((await client(t.base).post(SEND, { email: 'pending@example.com' })).status, 200);
  const dir = mkdtempSync(join(tmpdir(), 'mbot2-qa-backup-'));
  try {
    const backup = await createBackup(t.db, dir);
    assert.equal(backup.ok, true);
    const copy = new DatabaseSync(join(dir, backup.file), { readOnly: true });
    try {
      const table = copy.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'email_signups'").get();
      const rows = table ? copy.prepare('SELECT COUNT(*) AS n FROM email_signups').get().n : 0;
      assert.equal(rows, 0);
    } finally { copy.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));
