import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createUser } from '../src/auth/users.js';
import { PASSWORD, client, loggedIn, makeUser, setSettings, startTestApp } from './helpers.js';

const NAME_ERROR = 'ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว';
let t;
before(async () => { t = await startTestApp(); });
after(() => t.close());

test('PATCH /me requires login', async () => {
  const res = await client(t.base).patch('/api/v1/me', { display_name: 'นก' });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'UNAUTHENTICATED');
});

test('PATCH /me validates the name', async () => {
  const user = await makeUser(t.db, 'validate');
  const c = await loggedIn(t.base, user);
  for (const bad of ['', '   ', 'ก'.repeat(41), 'a\u0007', '😀', 'นก😀', '❤\uFE0F', 'a_b', 123, null, undefined]) {
    const res = await c.patch('/api/v1/me', bad === undefined ? {} : { display_name: bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal(res.body.error.code, 'VALIDATION');
    assert.deepEqual(res.body.error.fields, { display_name: NAME_ERROR });
  }
  assert.equal(t.db.prepare('SELECT display_name FROM users WHERE id = ?').get(user.id).display_name, 'validate');
});

test('PATCH /me saves the name and clears the flag', async () => {
  const user = await createUser(t.db, { email: 'newbie@test.local', displayName: 'newbie', password: PASSWORD, needsDisplayName: true });
  const c = await loggedIn(t.base, user);
  assert.equal((await c.get('/api/v1/me')).body.user.needs_display_name, true);
  const res = await c.patch('/api/v1/me', { display_name: '  นกน้อย ', role: 'admin', email: 'x@y.z', is_owner: true });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.display_name, 'นกน้อย');
  assert.equal(res.body.user.needs_display_name, false);
  assert.equal(res.body.user.role, 'member');
  assert.equal(res.body.user.email, 'newbie@test.local');
  assert.ok(Array.isArray(res.body.permissions));
  assert.deepEqual((await c.get('/api/v1/me')).body.user, res.body.user);
  const audit = t.db.prepare("SELECT * FROM audit_log WHERE action = 'user.profile' AND target_id = ?").all(user.id);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].summary, 'ตั้งชื่อที่แสดงเป็น นกน้อย');
  assert.equal(audit[0].actor_id, user.id);
  assert.deepEqual(JSON.parse(audit[0].before), { display_name: 'newbie' });
  assert.deepEqual(JSON.parse(audit[0].after), { display_name: 'นกน้อย' });
  // Saving the same name again (e.g. from /welcome) still succeeds and is audited.
  assert.equal((await c.patch('/api/v1/me', { display_name: 'นกน้อย' })).status, 200);
  assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'user.profile' AND target_id = ?").get(user.id).n, 2);
});

test('PATCH /me only changes the caller', async () => {
  const me = await makeUser(t.db, 'self');
  const other = await makeUser(t.db, 'other');
  const c = await loggedIn(t.base, me);
  assert.equal((await c.patch('/api/v1/me', { display_name: 'Self', id: other.id })).status, 200);
  assert.equal(t.db.prepare('SELECT display_name FROM users WHERE id = ?').get(other.id).display_name, 'other');
});

test('PATCH /me works in maintenance mode', async () => {
  const user = await makeUser(t.db, 'maint');
  const c = await loggedIn(t.base, user);
  await setSettings(t.db, { maintenance: true });
  try {
    assert.equal((await c.patch('/api/v1/me', { display_name: 'ปิดปรับปรุง' })).status, 200);
  } finally { await setSettings(t.db, { maintenance: false }); }
});

test('PATCH /me is rate limited per user', async () => {
  const user = await makeUser(t.db, 'spammy');
  const c = await loggedIn(t.base, user);
  for (let i = 0; i < 20; i++) assert.equal((await c.patch('/api/v1/me', { display_name: `n${i}` })).status, 200);
  const res = await c.patch('/api/v1/me', { display_name: 'too many' });
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'RATE_LIMITED');
});

test('PATCH /me stores Thai names with a single space between words', async () => {
  const user = await makeUser(t.db, 'thai');
  const c = await loggedIn(t.base, user);
  const res = await c.patch('/api/v1/me', { display_name: '  สมชาย   ใจดี ' });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.display_name, 'สมชาย ใจดี');
  assert.equal((await c.patch('/api/v1/me', { display_name: 'น้ำค้าง' })).body.user.display_name, 'น้ำค้าง');
});
