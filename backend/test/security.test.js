import assert from 'node:assert/strict';
import { test } from 'node:test';
import WebSocket from 'ws';
import { client, codeFrom, fakeMailer, loggedIn, makeUser, startTestApp, setSettings, ORIGIN } from './helpers.js';
import { sessionCookie } from '../src/auth/sessions.js';
import { readConfig } from '../src/config/security.js';
import { createUser } from '../src/auth/users.js';

async function fixture(fn, options = {}) {
  const t = await startTestApp(options);
  try { await fn({ ...t, mailer: options.mailer }); } finally { await t.close(); }
}

test('guests cannot stop or read a mission; public site remains readable', () => fixture(async (t) => {
  const c = client(t.base);
  for (const path of ['/api/v1/sim/state', '/api/v1/mission/current', '/api/v1/telemetry/topics']) {
    assert.equal((await c.get(path)).status, 401, path);
  }
  assert.equal((await c.post('/api/v1/sim/stop')).status, 401);
  assert.equal((await c.get('/api/v1/site')).status, 200);
}));

test('browser requests cannot bypass origin checks by omitting Origin', () => fixture(async (t) => {
  const user = await makeUser(t.db, 'csrf');
  const c = await loggedIn(t.base, user);
  const response = await fetch(t.base + '/api/v1/auth/logout', {
    method: 'POST', headers: { Cookie: c.cookie(), 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(response.status, 403);
  assert.ok((await c.get('/api/v1/me')).body.user);
  const cross = await fetch(t.base + '/api/v1/telemetry/team', {
    headers: { Cookie: c.cookie(), 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(cross.status, 403);
}));

test('login accepts JSON only and rejects oversized passwords before hashing', () => fixture(async (t) => {
  const form = await fetch(t.base + '/api/v1/auth/login', {
    method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'email=a%40b.local&password=x',
  });
  assert.equal(form.status, 415);
  assert.equal((await client(t.base).post('/api/v1/auth/login', { email: 'x@test.local', password: 'x'.repeat(1025) })).status, 400);
}));

test('login throttles normalized accounts even with forged forwarded IPs', () => fixture(async (t) => {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(t.base + '/api/v1/auth/login', {
      method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'X-Forwarded-For': `192.0.2.${i}` },
      body: JSON.stringify({ email: i % 2 ? ' VICTIM@test.local ' : 'victim@test.local', password: 'wrong' }),
    });
    assert.equal(r.status, 401);
  }
  const r = await client(t.base).post('/api/v1/auth/login', { email: 'victim@test.local', password: 'wrong' });
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get('retry-after')) > 0);
}));

test('IP budget cannot be bypassed using a different forwarded IP and account', () => fixture(async (t) => {
  for (let i = 0; i < 30; i++) {
    const r = await fetch(t.base + '/api/v1/auth/login', {
      method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'X-Forwarded-For': `192.0.2.${i}` },
      body: JSON.stringify({ email: `u${i}@test.local`, password: 'wrong' }),
    });
    assert.equal(r.status, 401);
  }
  assert.equal((await client(t.base).post('/api/v1/auth/login', { email: 'new@test.local', password: 'wrong' })).status, 429);
}));

test('email sign-up ignores requested administrator privileges', () => fixture(async (t) => {
  const c = client(t.base);
  await c.post('/api/v1/auth/signup/send-code', { email: 'role@test.local', role: 'admin' });
  const verified = await c.post('/api/v1/auth/signup/verify-code', { email: 'role@test.local', code: codeFrom(t.mailer.sent[0]) });
  const result = await c.post('/api/v1/auth/signup/complete', {
    signup_token: verified.body.signup_token, password: 'valid-long-password', role: 'admin', is_owner: true, email: 'other@test.local',
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.user.role, 'member');
  assert.equal(result.body.user.is_owner, false);
  assert.equal(result.body.user.email, 'role@test.local');
}, { mailer: fakeMailer() }));

test('secure cookie mode is applied to login and logout; production requires it', () => fixture(async (t) => {
  const user = await makeUser(t.db, 'secure');
  const c = client(t.base);
  assert.match((await c.login(user.email)).headers.get('set-cookie'), /; Secure/);
  assert.match((await c.post('/api/v1/auth/logout')).headers.get('set-cookie'), /; Secure/);
  assert.match(sessionCookie('abc', 7, true), /; Secure/);
  assert.throws(() => readConfig({ NODE_ENV: 'production' }), /COOKIE_SECURE/);
  assert.equal(readConfig({ NODE_ENV: 'production', MBOT2_COOKIE_SECURE: 'true' }).cookieSecure, true);
}, { cookieSecure: true }));

test('API security headers and oversized JSON errors do not disclose internals', () => fixture(async (t) => {
  const response = await client(t.base).get('/api/v1/site');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const r = await fetch(t.base + '/api/v1/auth/login', {
    method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'x'.repeat(110000) }),
  });
  assert.equal(r.status, 413);
  assert.equal((await r.json()).error.code, 'PAYLOAD_TOO_LARGE');
}));


test('successful login rotates the presented session and existing passwords still work', () => fixture(async (t) => {
  const user = await makeUser(t.db, 'rotate');
  const c = await loggedIn(t.base, user);
  const previous = c.cookie();
  assert.equal((await c.login(user.email)).status, 200);
  assert.notEqual(c.cookie(), previous);
  const old = await fetch(t.base + '/api/v1/me', { headers: { Cookie: previous } }).then(r => r.json());
  assert.equal(old.user, null);
  assert.ok((await c.get('/api/v1/me')).body.user);
}));

test('new accounts require 8 characters and cannot submit oversized passwords', () => fixture(async (t) => {
  const c = client(t.base);
  await c.post('/api/v1/auth/signup/send-code', { email: 'short@test.local' });
  const { signup_token } = (await c.post('/api/v1/auth/signup/verify-code', { email: 'short@test.local', code: codeFrom(t.mailer.sent[0]) })).body;
  const seven = await c.post('/api/v1/auth/signup/complete', { signup_token, password: 'sevench' });
  assert.equal(seven.status, 400);
  assert.equal(seven.body.error.fields.password, 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
  assert.equal((await c.post('/api/v1/auth/signup/complete', { signup_token, password: 'x'.repeat(1025) })).status, 400);
  assert.equal((await client(t.base).post('/api/v1/auth/signup/complete', { signup_token, password: 'eightchr' })).status, 201);
}, { mailer: fakeMailer() }));

test('account without a password cannot log in even with the dummy password', () => fixture(async (t) => {
  await createUser(t.db, { email: 'g@test.local', displayName: 'G', password: null });
  const dummy = await client(t.base).post('/api/v1/auth/login', { email: 'g@test.local', password: 'unknown-account-dummy-password' });
  assert.equal(dummy.status, 401);
  assert.equal(dummy.body.error.code, 'BAD_CREDENTIALS');
  assert.equal(dummy.headers.get('set-cookie'), null);
  const empty = await client(t.base).post('/api/v1/auth/login', { email: 'g@test.local', password: '' });
  assert.ok([400, 401].includes(empty.status), String(empty.status));
  const failed = t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'auth.failed'").get().n;
  assert.ok(failed >= 1);
}));


test('password-change attempts are limited separately from login', () => fixture(async (t) => {
  const user = await makeUser(t.db, 'pw-limit');
  const c = await loggedIn(t.base, user);
  for (let i = 0; i < 10; i++) {
    assert.equal((await c.post('/api/v1/me/password', { current: 'wrong', next: 'valid-new-password' })).status, 400);
  }
  assert.equal((await c.post('/api/v1/me/password', { current: 'wrong', next: 'valid-new-password' })).status, 429);
}));

test('retired registration is still throttled', () => fixture(async (t) => {
  await setSettings(t.db, { registration: 'open' });
  const c = client(t.base);
  for (let i = 0; i < 10; i++) assert.equal((await c.post('/api/v1/auth/register', {})).status, 410);
  const limited = await c.post('/api/v1/auth/register', {});
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
}));

test('mail config', () => {
  assert.deepEqual(readConfig({}).mail, { user: '', password: '', fromName: 'mBot2 Maze Ops' });
  const mail = readConfig({ GMAIL_USER: '  team@gmail.com ', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop', MAIL_FROM_NAME: 'ทีม\r\nBcc: x' }).mail;
  assert.equal(mail.user, 'team@gmail.com');
  assert.equal(mail.password, 'abcdefghijklmnop');
  assert.doesNotMatch(mail.fromName, /[\r\n]/);
  assert.match(mail.fromName, /^ทีม/);
  assert.equal(readConfig({ MAIL_FROM_NAME: 'x'.repeat(150) }).mail.fromName.length, 100);
  assert.equal(readConfig({ MAIL_FROM_NAME: '  ' }).mail.fromName, 'mBot2 Maze Ops');
});

test('/site reports email_signup', async () => {
  await fixture(async (t) => assert.equal((await client(t.base).get('/api/v1/site')).body.email_signup, true), { mailer: fakeMailer() });
  await fixture(async (t) => assert.equal((await client(t.base).get('/api/v1/site')).body.email_signup, false), { mailer: null });
  await fixture(async (t) => assert.equal((await client(t.base).get('/api/v1/site')).body.email_signup, false));
});
