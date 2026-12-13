import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { permissionsFor } from '../src/auth/permissions.js';
import { createSession } from '../src/auth/sessions.js';
import { createUser, emailLocalPart, toDisplayName, updateDisplayName, validateDisplayName } from '../src/auth/users.js';
import { client, loggedIn, makeUser, setSettings, startTestApp } from './helpers.js';

let t;
before(async () => { t = await startTestApp(); });
after(() => t.close());

test('login sets an HttpOnly session cookie; wrong password is 401', async () => {
  const user = await makeUser(t.db, 'ann');
  const c = client(t.base);
  const bad = await c.post('/api/v1/auth/login', { email: user.email, password: 'nope-nope' });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error.code, 'BAD_CREDENTIALS');
  const ok = await c.login(user.email);
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /^sid=.+HttpOnly; SameSite=Lax/);
  assert.equal(ok.body.user.email, 'ann@test.local');
  assert.equal(ok.body.user.password_hash, undefined);
  assert.ok(ok.body.permissions.includes('console.use'));
});

test('/me without a session is a guest', async () => {
  const res = await client(t.base).get('/api/v1/me');
  assert.deepEqual(res.body, { user: null, permissions: [], trial: null });
});

test('logout revokes the session', async () => {
  const user = await makeUser(t.db, 'bob');
  const c = await loggedIn(t.base, user);
  const cookie = c.cookie();
  await c.post('/api/v1/auth/logout');
  const res = await fetch(`${t.base}/api/v1/me`, { headers: { Cookie: cookie } }).then((r) => r.json());
  assert.equal(res.user, null);
});

test('suspended user cannot log in and gets the reason', async () => {
  const user = await makeUser(t.db, 'sus');
  t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(user.id);
  t.db.prepare(`INSERT INTO suspensions (user_id, kind, reason_code, message_to_user, until, created_by, created_at)
    VALUES (?, 'suspend', 'spam', 'พักก่อนนะ', '2999-01-01T00:00:00.000Z', 'x', '2026-01-01')`).run(user.id);
  const res = await client(t.base).login(user.email);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'SUSPENDED');
  assert.equal(res.body.error.reason, 'spam');
  assert.equal(res.body.error.message_to_user, 'พักก่อนนะ');
});

test('expired suspension lifts itself at login', async () => {
  const user = await makeUser(t.db, 'back');
  t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(user.id);
  t.db.prepare(`INSERT INTO suspensions (user_id, kind, reason_code, until, created_by, created_at)
    VALUES (?, 'suspend', 'spam', '2000-01-01T00:00:00.000Z', 'x', '2000-01-01')`).run(user.id);
  assert.equal((await client(t.base).login(user.email)).status, 200);
});

test('change password keeps this session and revokes others', async () => {
  const user = await makeUser(t.db, 'pw');
  const a = await loggedIn(t.base, user);
  const b = await loggedIn(t.base, user);
  const res = await a.post('/api/v1/me/password', { current: 'correct-horse-9', next: 'brand-new-pass' });
  assert.equal(res.status, 204);
  assert.ok((await a.get('/api/v1/me')).body.user);
  assert.equal((await b.get('/api/v1/me')).body.user, null);
});

test('permission table matches roles-permissions.md', () => {
  assert.ok(!permissionsFor({ role: 'member' }).includes('admin.access'));
  assert.ok(permissionsFor({ role: 'admin' }).includes('audit.view'));
  assert.ok(!permissionsFor({ role: 'admin' }).includes('users.role'));
  assert.ok(permissionsFor({ role: 'admin', is_owner: 1 }).includes('users.role'));
  assert.deepEqual(permissionsFor(null), []);
});

test('me reports has_password', async () => {
  await createUser(t.db, { email: 'has@test.local', displayName: 'Has', password: 'long-enough-pass-1' });
  const c = client(t.base);
  const login = await c.post('/api/v1/auth/login', { email: 'has@test.local', password: 'long-enough-pass-1' });
  assert.equal(login.status, 200);
  const me = await c.get('/api/v1/me');
  for (const body of [login.body, me.body]) {
    assert.equal(body.user.has_password, true);
    assert.equal(Object.hasOwn(body.user, 'google_sub'), false);
    assert.equal(Object.hasOwn(body.user, 'password_hash'), false);
  }
});

test('password change on an account without a password returns NO_PASSWORD', async () => {
  const user = await createUser(t.db, { email: 'nopass@test.local', displayName: 'NoPass', password: null });
  const token = await createSession(t.db, user.id);
  const headers = { Origin: 'http://localhost:5173', Cookie: `sid=${token}`, 'Content-Type': 'application/json' };
  const me = await fetch(`${t.base}/api/v1/me`, { headers }).then((r) => r.json());
  assert.equal(me.user.has_password, false);
  const res = await fetch(`${t.base}/api/v1/me/password`, {
    method: 'POST', headers, body: JSON.stringify({ current: '', next: 'brand-new-pass' }),
  });
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.error.code, 'NO_PASSWORD');
  assert.equal(body.error.message, 'บัญชีนี้เข้าสู่ระบบด้วย Google จึงยังไม่มีรหัสผ่านให้เปลี่ยน');
  assert.equal(t.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id).password_hash, null);
  assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'user.password' AND target_id = ?").get(user.id).n, 0);
});

test('site maps a stored invite mode to closed', async () => {
  await setSettings(t.db, { registration: 'invite' });
  assert.equal((await client(t.base).get('/api/v1/site')).body.registration, 'closed');
  await setSettings(t.db, { registration: 'open' });
  assert.equal((await client(t.base).get('/api/v1/site')).body.registration, 'open');
});

test('publicUser exposes email_verified and needs_display_name', async () => {
  const plain = await makeUser(t.db, 'flags');
  const c = await loggedIn(t.base, plain);
  const me = (await c.get('/api/v1/me')).body.user;
  assert.equal(me.email_verified, false);
  assert.equal(me.needs_display_name, false);
  assert.equal(Object.hasOwn(me, 'email_verified_at'), false);

  const verified = await createUser(t.db, {
    email: 'verified@test.local', displayName: 'verified', password: 'long-enough-pass-1',
    emailVerifiedAt: '2026-12-12T00:00:00.000Z', needsDisplayName: true,
  });
  assert.equal(verified.email_verified_at, '2026-12-12T00:00:00.000Z');
  assert.equal(verified.needs_display_name, 1);
  const token = await createSession(t.db, verified.id);
  const body = await fetch(`${t.base}/api/v1/me`, { headers: { Cookie: `sid=${token}` } }).then((r) => r.json());
  assert.equal(body.user.email_verified, true);
  assert.equal(body.user.needs_display_name, true);
});

test('validateDisplayName allows only letters, digits and single spaces', () => {
  assert.equal(validateDisplayName('  นก  '), 'นก');
  for (const good of ['น้ำค้าง', 'สมชาย ใจดี', 'Nok 99', 'José', '李小龙', 'ก'.repeat(40), '๑๒๓']) {
    assert.equal(validateDisplayName(good), good, good);
  }
  // Whitespace runs collapse to one space; the collapsed value is what gets stored.
  assert.equal(validateDisplayName('  สมชาย \t\n  ใจดี '), 'สมชาย ใจดี');
  assert.equal(validateDisplayName('a\nb'), 'a b');
  for (const bad of ['', '   ', 'a\u0007', 'a\u007f', 'ก'.repeat(41), '😀', 'นก😀', '1\uFE0F\u20E3', '❤\uFE0F', '👍🏽', '🇹🇭',
    'a_b', 'a.b', 'a-b', 'นก!', 'a\u{E0100}', 123, null, undefined, ['นก']]) {
    assert.equal(validateDisplayName(bad), null, JSON.stringify(bad));
  }
  assert.equal(validateDisplayName('😀'.repeat(40)), null);
});

test('toDisplayName turns any text into a valid name or an empty string', () => {
  assert.equal(toDisplayName('Nok 😀 Smith'), 'Nok Smith');
  assert.equal(toDisplayName('nok.s_99'), 'nok s 99');
  assert.equal(toDisplayName('  สมชาย   ใจดี!! '), 'สมชาย ใจดี');
  assert.equal(toDisplayName('😀❤️🇹🇭'), '');
  assert.equal(toDisplayName('1\uFE0F\u20E3'), '1');
  assert.equal(toDisplayName('a'.repeat(39) + ' ' + 'b'.repeat(5)), 'a'.repeat(39));
  assert.equal(toDisplayName('ก'.repeat(45)), 'ก'.repeat(40));
  for (const raw of ['Nok 😀 Smith', 'x.y_z-1', 'ก'.repeat(45), '  a  b  ']) {
    assert.equal(validateDisplayName(toDisplayName(raw)), toDisplayName(raw), raw);
  }
});

test('emailLocalPart prefills a valid name from the part before @', () => {
  assert.equal(emailLocalPart('nok@example.com'), 'nok');
  assert.equal(emailLocalPart('nok.s_99@x.com'), 'nok s 99');
  assert.equal(emailLocalPart('first.last+tag@example.com'), 'first last tag');
  assert.equal(emailLocalPart('___@example.com'), 'สมาชิก');
  assert.equal(emailLocalPart('l'.repeat(50) + '@example.com'), 'l'.repeat(40));
});

test('updateDisplayName saves the name and clears needs_display_name', async () => {
  const user = await createUser(t.db, { email: 'rename@test.local', displayName: 'rename', password: null, needsDisplayName: true });
  const updated = await updateDisplayName(t.db, user.id, 'ชื่อใหม่');
  assert.equal(updated.display_name, 'ชื่อใหม่');
  assert.equal(updated.needs_display_name, 0);
});

test('register is retired', async () => {
  const expected = { status: 410, body: { error: { code: 'EMAIL_SIGNUP_REQUIRED', message: 'สมัครด้วยรหัสยืนยันทางอีเมลที่หน้าสมัครสมาชิก' } } };
  const valid = { display_name: 'New', email: 'brand-new@test.local', password: 'long-enough-pass-1' };
  const bodies = [valid, { ...valid, email: 'dupe@test.local' }, { ...valid, email: 'DUPE@test.local' },
    { ...valid, invite: 'RETIRED-1' }, { ...valid, invite: 'WRONG' }, {}];
  // One app per mode: the old per-IP limit (10/hour) still applies.
  for (const mode of ['open', 'closed', 'invite']) {
    const fresh = await startTestApp();
    try {
      await makeUser(fresh.db, 'dupe');
      fresh.db.prepare(`INSERT INTO invites (code, role, created_by, created_at, expires_at)
        VALUES ('RETIRED-1', 'member', 'x', '2026-01-01', '2999-01-01')`).run();
      await setSettings(fresh.db, { registration: mode });
      for (const body of bodies) {
        const res = await client(fresh.base).post('/api/v1/auth/register', body);
        assert.deepEqual({ status: res.status, body: res.body }, expected, `${mode} ${JSON.stringify(body)}`);
        assert.equal(res.headers.get('set-cookie'), null);
      }
      assert.equal(fresh.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
      assert.equal(fresh.db.prepare("SELECT used_at FROM invites WHERE code = 'RETIRED-1'").get().used_at, null);
      assert.equal(fresh.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'user.register'").get().n, 0);
    } finally { await fresh.close(); }
  }
});

test('display names need a letter or digit at the start of every word and no invisible or emoji characters', () => {
  for (const good of ['สมชาย ใจดี', 'น้ำค้าง', 'ฤๅษี', 'เด็กๆ', 'ไก่ แม่ โอ่ง ใบ', 'ผู้ใหญ่บ้าน 2', 'á', 'Zoë']) {
    assert.equal(validateDisplayName(good), good, good);
  }
  for (const bad of ['่', '้้้', '́'.repeat(40), 'a ́b', 'ㅤ', 'ﾠ', 'ᅟ', 'aㅤㅤb', 'a᠋b', 'a͏b', 'a឴b', 'aℹ', 'ℹ']) {
    assert.equal(validateDisplayName(bad), null, JSON.stringify(bad));
  }
});

test('toDisplayName drops marks at the start of a word and invisible letters', () => {
  assert.equal(toDisplayName('่นก'), 'นก');
  assert.equal(toDisplayName('a.่b'), 'a b');
  assert.equal(toDisplayName('้้้'), '');
  assert.equal(toDisplayName('aㅤb'), 'a b');
  assert.equal(toDisplayName('infoℹ'), 'info');
  assert.equal(toDisplayName('ผู้ใหญ่บ้าน_2'), 'ผู้ใหญ่บ้าน 2');
});
