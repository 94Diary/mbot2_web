import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TRIAL_COOKIE, TRIAL_MAX_ACTIVE, TRIAL_TTL_MS, clearedTrialCookie, createTrialStore, trialCookie,
} from '../src/auth/trials.js';
import { createSession } from '../src/auth/sessions.js';
import { revokeSession } from '../src/auth/sessions.js';
import { thaiDay } from '../src/db/visits.js';
import { ORIGIN, PASSWORD, client, codeFrom, fakeGoogle, fakeMailer, makeUser, setSettings, startTestApp } from './helpers.js';

const HOUR = 3600000;

// ===== store =====
test('constants', () => {
  assert.equal(TRIAL_COOKIE, 'trial');
  assert.equal(TRIAL_TTL_MS, 2 * HOUR);
  assert.equal(TRIAL_MAX_ACTIVE, 1000);
});

test('create/find/revoke', () => {
  const store = createTrialStore();
  const made = store.create();
  assert.equal(store.find(made.token).expires_at, made.expires_at);
  assert.equal(store.size(), 1);
  store.revoke(made.token);
  assert.equal(store.find(made.token), null);
  assert.equal(store.size(), 0);
});

test('expires after 2 hours with a fake clock', () => {
  let now = Date.parse('2026-12-13T08:00:00.000Z');
  const store = createTrialStore({ now: () => now });
  const made = store.create();
  assert.equal(made.expires_at, '2026-12-13T10:00:00.000Z');
  now += TRIAL_TTL_MS - 1;
  assert.ok(store.find(made.token));
  now += 1;
  assert.equal(store.find(made.token), null);
});

test('refuses when maxActive reached', () => {
  let now = 0;
  const store = createTrialStore({ now: () => now, maxActive: 2 });
  assert.ok(store.create());
  assert.ok(store.create());
  assert.equal(store.create(), null);
  now += TRIAL_TTL_MS;
  assert.ok(store.create());
});

test('rejects malformed tokens', () => {
  const store = createTrialStore();
  for (const bad of ['', 'x', 'x'.repeat(200), 123, null, undefined, {}]) assert.equal(store.find(bad), null);
});

test('cookie strings', () => {
  assert.equal(trialCookie('t', true), 'trial=t; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200; Secure');
  assert.equal(trialCookie('t', false), 'trial=t; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200');
  assert.equal(clearedTrialCookie(false), 'trial=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  assert.equal(clearedTrialCookie(true), 'trial=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure');
});

// ===== endpoints =====
const TRIAL = '/api/v1/auth/trial';
async function raw(base, method, path, { cookie, body } = {}) {
  const headers = { Origin: ORIGIN };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers, setCookies: res.headers.getSetCookie() };
}
const visits = async (db) => (await db.prepare('SELECT * FROM daily_visits WHERE day = ?').get(thaiDay())) ?? { trials: 0, trial_signups: 0 };
const trialValue = (res) => res.setCookies.find((c) => c.startsWith('trial='))?.split(';')[0];

test('POST /auth/trial creates a 2h guest session and counts it', async () => {
  const t = await startTestApp();
  try {
    const res = await raw(t.base, 'POST', TRIAL, { body: {} });
    assert.equal(res.status, 201);
    assert.equal(res.body.user, null);
    assert.deepEqual(res.body.permissions, []);
    assert.deepEqual(Object.keys(res.body.trial), ['expires_at']);
    assert.ok(Math.abs(Date.parse(res.body.trial.expires_at) - (Date.now() + TRIAL_TTL_MS)) < 5000);
    const cookie = res.setCookies.find((c) => c.startsWith('trial='));
    assert.match(cookie, /^trial=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=7200$/);
    const me = await raw(t.base, 'GET', '/api/v1/me', { cookie: trialValue(res) });
    assert.equal(me.body.trial.expires_at, res.body.trial.expires_at);
    assert.equal(me.body.user, null);
    assert.equal((await visits(t.db)).trials, 1);
    assert.equal(t.app.trials.size(), 1);
    // no audit row, no user row
    assert.equal((await t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'trial%'").get()).n, 0);
    assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM users').get()).n, 0);
  } finally { await t.close(); }
});

test('Secure flag follows cookieSecure', async () => {
  const t = await startTestApp({ cookieSecure: true });
  try {
    const res = await raw(t.base, 'POST', TRIAL, { body: {} });
    assert.match(res.setCookies.find((c) => c.startsWith('trial=')), /; Secure$/);
  } finally { await t.close(); }
});

test('repeat with a live cookie returns the same session without counting', async () => {
  const t = await startTestApp();
  try {
    const first = await raw(t.base, 'POST', TRIAL, { body: {} });
    const again = await raw(t.base, 'POST', TRIAL, { cookie: trialValue(first), body: {} });
    assert.equal(again.status, 200);
    assert.equal(again.body.trial.expires_at, first.body.trial.expires_at);
    assert.equal(again.setCookies.length, 0);
    assert.equal((await visits(t.db)).trials, 1);
    assert.equal(t.app.trials.size(), 1);
  } finally { await t.close(); }
});

test('sixth new guest from one IP in an hour is 429', async () => {
  const t = await startTestApp();
  try {
    for (let i = 0; i < 5; i += 1) assert.equal((await raw(t.base, 'POST', TRIAL, { body: {} })).status, 201);
    const sixth = await raw(t.base, 'POST', TRIAL, { body: {} });
    assert.equal(sixth.status, 429);
    assert.equal(sixth.body.error.code, 'RATE_LIMITED');
    assert.ok(Number(sixth.headers.get('retry-after')) >= 1);
    assert.equal(sixth.setCookies.length, 0);
    assert.equal((await visits(t.db)).trials, 5);
  } finally { await t.close(); }
});

test('logged-in user gets 409; maintenance gets 503', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'm');
    const c = client(t.base);
    await c.login(user.email);
    const res = await c.post(TRIAL, {});
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
    assert.equal((await visits(t.db)).trials, 0);
    await setSettings(t.db, { maintenance: true });
    const down = await raw(t.base, 'POST', TRIAL, { body: {} });
    assert.equal(down.status, 503);
    assert.equal(down.body.error.code, 'MAINTENANCE');
    assert.equal(down.setCookies.length, 0);
  } finally { await t.close(); }
});

test('DELETE /auth/trial clears the guest', async () => {
  const t = await startTestApp();
  try {
    const made = await raw(t.base, 'POST', TRIAL, { body: {} });
    const cookie = trialValue(made);
    const gone = await raw(t.base, 'DELETE', TRIAL, { cookie });
    assert.equal(gone.status, 204);
    assert.equal(gone.setCookies.find((c) => c.startsWith('trial=')), 'trial=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    assert.equal((await raw(t.base, 'GET', '/api/v1/me', { cookie })).body.trial, null);
    assert.equal((await raw(t.base, 'DELETE', TRIAL)).status, 204);
  } finally { await t.close(); }
});

test('/me has trial: null for members and anonymous', async () => {
  const t = await startTestApp();
  try {
    assert.equal((await raw(t.base, 'GET', '/api/v1/me')).body.trial, null);
    const user = await makeUser(t.db, 'm');
    const c = client(t.base);
    await c.login(user.email);
    const made = await raw(t.base, 'POST', TRIAL, { body: {} });
    const both = await fetch(`${t.base}/api/v1/me`, { headers: { Cookie: `${c.cookie()}; ${trialValue(made)}` } });
    const body = await both.json();
    assert.ok(body.user);
    assert.equal(body.trial, null);
  } finally { await t.close(); }
});

test('full store answers 429', async () => {
  const t = await startTestApp({ trials: createTrialStore({ maxActive: 0 }) });
  try {
    const res = await raw(t.base, 'POST', TRIAL, { body: {} });
    assert.equal(res.status, 429);
    assert.equal(res.body.error.code, 'RATE_LIMITED');
    assert.equal(res.headers.get('retry-after'), '60');
    assert.equal((await visits(t.db)).trials, 0);
  } finally { await t.close(); }
});

test('a failing visit counter revokes the guest and sends no cookie', async () => {
  const t = await startTestApp();
  try {
    await t.db.exec('DROP TABLE daily_visits');
    const res = await raw(t.base, 'POST', TRIAL, { body: {} });
    assert.equal(res.status, 500);
    assert.equal(res.setCookies.length, 0);
    assert.equal(t.app.trials.size(), 0);
    assert.doesNotMatch(JSON.stringify(res.body), /daily_visits|SQL/i);
  } finally { await t.close(); }
});

test('trial endpoints need an allowed Origin', async () => {
  const t = await startTestApp();
  try {
    const res = await fetch(t.base + TRIAL, { method: 'POST', headers: { Origin: 'http://evil.test', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 403);
    assert.equal(t.app.trials.size(), 0);
  } finally { await t.close(); }
});

test('GET /admin/roles lists the trial role', async () => {
  const t = await startTestApp();
  try {
    const admin = await makeUser(t.db, 'admin', { role: 'admin' });
    const c = client(t.base);
    await c.login(admin.email);
    const roles = (await c.get('/api/v1/admin/roles')).body.roles;
    assert.deepEqual(roles.map((r) => r.key), ['guest', 'trial', 'member', 'admin', 'owner']);
    const trial = roles.find((r) => r.key === 'trial');
    assert.equal(trial.count, null);
    assert.deepEqual(trial.permissions, []);
  } finally { await t.close(); }
});

// ===== sign-up / login during a guest session =====
async function guestCookie(t) {
  return trialValue(await raw(t.base, 'POST', TRIAL, { body: {} }));
}

async function emailSignup(t, mailer, cookie, email = 'new@example.com') {
  await raw(t.base, 'POST', '/api/v1/auth/signup/send-code', { body: { email } });
  const code = codeFrom(mailer.sent.at(-1));
  const verified = await raw(t.base, 'POST', '/api/v1/auth/signup/verify-code', { body: { email, code } });
  return raw(t.base, 'POST', '/api/v1/auth/signup/complete', { cookie, body: { signup_token: verified.body.signup_token, password: PASSWORD } });
}

test('email sign-up during a guest session counts a conversion', async () => {
  const mailer = fakeMailer();
  const t = await startTestApp({ mailer });
  try {
    const cookie = await guestCookie(t);
    const done = await emailSignup(t, mailer, cookie);
    assert.equal(done.status, 201);
    assert.ok(done.setCookies.some((c) => c.startsWith('sid=')));
    assert.ok(done.setCookies.some((c) => /^trial=;.*Max-Age=0/.test(c)));
    assert.equal((await visits(t.db)).trial_signups, 1);
    assert.equal(t.app.trials.find(cookie.slice('trial='.length)), null);
    const sid = done.setCookies.find((c) => c.startsWith('sid=')).split(';')[0];
    assert.ok((await raw(t.base, 'GET', '/api/v1/me', { cookie: sid })).body.user);
  } finally { await t.close(); }
});

test('sign-up without a guest cookie does not count', async () => {
  const mailer = fakeMailer();
  const t = await startTestApp({ mailer });
  try {
    const done = await emailSignup(t, mailer, undefined);
    assert.equal(done.status, 201);
    assert.equal(done.setCookies.filter((c) => c.startsWith('trial=')).length, 0);
    assert.equal((await visits(t.db)).trial_signups, 0);
  } finally { await t.close(); }
});

test('login with a guest cookie revokes it without counting', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'm');
    const cookie = await guestCookie(t);
    const res = await raw(t.base, 'POST', '/api/v1/auth/login', { cookie, body: { email: user.email, password: PASSWORD } });
    assert.equal(res.status, 200);
    assert.ok(res.setCookies.some((c) => c.startsWith('sid=')));
    assert.ok(res.setCookies.some((c) => /^trial=;.*Max-Age=0/.test(c)));
    assert.equal((await visits(t.db)).trial_signups, 0);
    assert.equal(t.app.trials.find(cookie.slice('trial='.length)), null);
  } finally { await t.close(); }
});

test('failed login keeps the guest session', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'm');
    const cookie = await guestCookie(t);
    const res = await raw(t.base, 'POST', '/api/v1/auth/login', { cookie, body: { email: user.email, password: 'wrong-password-1' } });
    assert.equal(res.status, 401);
    assert.ok(t.app.trials.find(cookie.slice('trial='.length)));
  } finally { await t.close(); }
});

async function googleCallback(t, google, extraCookie) {
  const start = await fetch(`${t.base}/api/v1/auth/google/start`, { redirect: 'manual' });
  const oauth = start.headers.getSetCookie().find((c) => c.startsWith('g_oauth=')).split(';')[0];
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const res = await fetch(`${t.base}/api/v1/auth/google/callback?${new URLSearchParams({ code: 'c', state })}`, {
    redirect: 'manual', headers: { 'Sec-Fetch-Site': 'cross-site', Cookie: [oauth, extraCookie].filter(Boolean).join('; ') },
  });
  return { status: res.status, setCookies: res.headers.getSetCookie() };
}

test('Google account creation with a guest cookie counts', async () => {
  const t = await startTestApp({ googleClient: fakeGoogle() });
  try {
    const cookie = await guestCookie(t);
    const res = await googleCallback(t, null, cookie);
    assert.equal(res.status, 302);
    assert.ok(res.setCookies.some((c) => c.startsWith('sid=')));
    assert.ok(res.setCookies.some((c) => /^trial=;.*Max-Age=0/.test(c)));
    assert.equal((await visits(t.db)).trial_signups, 1);
    assert.equal(t.app.trials.size(), 0);
  } finally { await t.close(); }
});

test('Google sign-in to an existing account revokes the guest without counting', async () => {
  const t = await startTestApp({ googleClient: fakeGoogle() });
  try {
    await googleCallback(t, null, null); // creates the account
    const cookie = await guestCookie(t);
    const res = await googleCallback(t, null, cookie);
    assert.ok(res.setCookies.some((c) => /^trial=;.*Max-Age=0/.test(c)));
    assert.equal((await visits(t.db)).trial_signups, 0);
    assert.equal(t.app.trials.size(), 0);
  } finally { await t.close(); }
});

test('a failing visit counter does not block sign-up', async () => {
  const mailer = fakeMailer();
  const t = await startTestApp({ mailer });
  try {
    const cookie = await guestCookie(t);
    await t.db.exec('DROP TABLE daily_visits');
    const done = await emailSignup(t, mailer, cookie);
    assert.equal(done.status, 201);
    assert.ok(done.setCookies.some((c) => c.startsWith('sid=')));
    assert.ok(done.setCookies.some((c) => /^trial=;.*Max-Age=0/.test(c)));
  } finally { await t.close(); }
});

test('an expired sid plus a valid trial cookie is a guest, not anonymous', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'm');
    const sid = await createSession(t.db, user.id);
    await revokeSession(t.db, sid);
    const cookie = await guestCookie(t);
    const res = await raw(t.base, 'GET', '/api/v1/me', { cookie: `sid=${sid}; ${cookie}` });
    assert.equal(res.body.user, null);
    assert.ok(res.body.trial);
  } finally { await t.close(); }
});
