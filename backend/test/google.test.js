import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createGoogleClient } from '../src/auth/google.js';
import { createSession } from '../src/auth/sessions.js';
import { createUser } from '../src/auth/users.js';
import { readConfig } from '../src/config/security.js';
import { PASSWORD, client, fakeGoogle, fakeIdToken, makeUser, setSettings, startTestApp } from './helpers.js';

const REDIRECT_URI = 'http://127.0.0.1:5173/api/v1/auth/google/callback';

async function fixture(fn, options = { googleClient: fakeGoogle() }) {
  const t = await startTestApp(options);
  try { await fn(t); } finally { await t.close(); }
}

const decodeCookie = (cookie) => JSON.parse(Buffer.from(cookie.slice('g_oauth='.length), 'base64url').toString('utf8'));
const encodeCookie = (value) => 'g_oauth=' + Buffer.from(JSON.stringify(value)).toString('base64url');

async function startFlow(base, query = {}, headers = {}) {
  const response = await fetch(`${base}/api/v1/auth/google/start?${new URLSearchParams(query)}`, { redirect: 'manual', headers });
  const location = response.headers.get('location');
  const setCookies = response.headers.getSetCookie();
  const raw = setCookies.find((c) => c.startsWith('g_oauth='));
  const cookie = raw ? raw.split(';')[0] : null;
  const state = location && URL.canParse(location) ? new URL(location).searchParams.get('state') : null;
  return { status: response.status, location, setCookies, cookie, state, body: await response.text() };
}

async function callback(base, { cookie, state, code = 'fake-code', error, extraCookie } = {}) {
  const query = error ? { error, ...(state ? { state } : {}) } : { ...(code ? { code } : {}), ...(state ? { state } : {}) };
  const cookies = [cookie, extraCookie].filter(Boolean).join('; ');
  const response = await fetch(`${base}/api/v1/auth/google/callback?${new URLSearchParams(query)}`, {
    redirect: 'manual',
    headers: { 'Sec-Fetch-Site': 'cross-site', ...(cookies ? { Cookie: cookies } : {}) },
  });
  const setCookies = response.headers.getSetCookie();
  const sidCookie = setCookies.find((c) => c.startsWith('sid='));
  return {
    status: response.status,
    location: response.headers.get('location'),
    setCookies,
    sid: sidCookie ? sidCookie.split(';')[0] : null,
    body: await response.text(),
  };
}

async function signIn(base, query = {}, options = {}) {
  const start = await startFlow(base, query);
  return callback(base, { cookie: start.cookie, state: start.state, ...options });
}

const me = (base, sid) => fetch(`${base}/api/v1/me`, { headers: { Cookie: sid } }).then((r) => r.json());
const countUsers = (db) => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
const assertClearsOAuth = (result) => {
  const cleared = result.setCookies.find((c) => c.startsWith('g_oauth=;'));
  assert.ok(cleared, 'g_oauth must be cleared');
  assert.match(cleared, /Max-Age=0/);
  assert.match(cleared, /Path=\/api\/v1\/auth\/google/);
};

test('start redirects to Google with PKCE and a g_oauth cookie', async () => {
  const google = fakeGoogle();
  const app = await startTestApp({ googleClient: google });
  try {
    const start = await startFlow(app.base, { next: '/console/history', entry: 'login' });
    assert.equal(start.status, 302);
    const url = new URL(start.location);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('scope'), 'openid email profile');
    assert.equal(url.searchParams.get('prompt'), 'select_account');
    for (const key of ['state', 'nonce', 'code_challenge']) assert.ok(url.searchParams.get(key), key);
    const raw = start.setCookies.find((c) => c.startsWith('g_oauth='));
    for (const part of ['Path=/api/v1/auth/google', 'HttpOnly', 'SameSite=Lax', 'Max-Age=600']) assert.ok(raw.includes(part), part);
    assert.doesNotMatch(raw, /Secure/);
    const saved = decodeCookie(start.cookie);
    assert.equal(saved.state, url.searchParams.get('state'));
    assert.equal(saved.nonce, url.searchParams.get('nonce'));
    assert.equal(saved.next, '/console/history');
    assert.equal(saved.entry, 'login');
    assert.ok(Math.abs(saved.iat - Date.now()) < 60000);
    for (const key of ['state', 'nonce', 'verifier']) assert.ok(Buffer.from(saved[key], 'base64url').length === 32, key);
    assert.equal(url.searchParams.get('code_challenge'), createHash('sha256').update(saved.verifier).digest('base64url'));
    // The verifier itself never leaves the server except in the token request.
    assert.ok(!start.location.includes(saved.verifier));
    const done = await callback(app.base, { cookie: start.cookie, state: start.state });
    assert.equal(done.status, 302);
    assert.equal(google.calls.find((c) => c.type === 'exchange').codeVerifier, saved.verifier);
  } finally { await app.close(); }
  // Secure cookie mode also marks g_oauth Secure.
  const secure = await startTestApp({ googleClient: fakeGoogle(), cookieSecure: true });
  try {
    const start = await startFlow(secure.base);
    assert.match(start.setCookies.find((c) => c.startsWith('g_oauth=')), /; Secure/);
    assert.match((await callback(secure.base, { cookie: start.cookie, state: start.state })).setCookies.find((c) => c.startsWith('g_oauth=;')), /; Secure/);
  } finally { await secure.close(); }
});

test('start without Google config redirects with GOOGLE_NOT_CONFIGURED', () => fixture(async (t) => {
  const login = await startFlow(t.base);
  assert.equal(login.status, 302);
  assert.equal(login.location, '/login?error=GOOGLE_NOT_CONFIGURED');
  assert.equal(login.cookie, null);
  const admin = await startFlow(t.base, { entry: 'admin' });
  assert.equal(admin.location, '/admin/login?error=GOOGLE_NOT_CONFIGURED');
  assert.equal(admin.cookie, null);
  const back = await callback(t.base, { state: 'x' });
  assert.equal(back.location, '/login?error=GOOGLE_NOT_CONFIGURED');
  assert.equal(back.sid, null);
}, { googleClient: null }));

test('site reports google_login', async () => {
  await fixture(async (t) => assert.equal((await client(t.base).get('/api/v1/site')).body.google_login, true));
  await fixture(async (t) => assert.equal((await client(t.base).get('/api/v1/site')).body.google_login, false), { googleClient: null });
  await fixture(async (t) => assert.equal((await client(t.base).get('/api/v1/site')).body.google_login, false), {});
});

test('new Google user is created when registration is open', () => fixture(async (t) => {
  const result = await signIn(t.base);
  assert.equal(result.status, 302);
  assert.equal(result.location, '/console');
  assert.ok(result.sid);
  assert.match(result.setCookies.find((c) => c.startsWith('sid=')), /HttpOnly; SameSite=Lax/);
  assertClearsOAuth(result);
  const body = await me(t.base, result.sid);
  assert.equal(body.user.email, 'new@example.com');
  assert.equal(body.user.display_name, 'New Person');
  assert.equal(body.user.has_password, false);
  assert.equal(body.user.role, 'member');
  assert.equal(body.user.is_owner, false);
  assert.equal(Object.hasOwn(body.user, 'google_sub'), false);
  const row = t.db.prepare('SELECT * FROM users WHERE id = ?').get(body.user.id);
  assert.equal(row.google_sub, 'g-sub-1');
  assert.equal(row.password_hash, null);
  assert.equal(row.status, 'active');
  const audit = t.db.prepare("SELECT * FROM audit_log WHERE action = 'user.register'").all();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].summary, 'สมัครสมาชิก New Person (Google)');
  assert.equal(audit[0].actor_id, body.user.id);
  assert.equal(audit[0].target_type, 'user');
  assert.equal(audit[0].target_id, body.user.id);
  // Password login stays impossible for this account.
  const login = await client(t.base).post('/api/v1/auth/login', { email: 'new@example.com', password: 'anything-at-all' });
  assert.equal(login.status, 401);
}));

test('display name falls back to the email local part', async () => {
  await fixture(async (t) => {
    const result = await signIn(t.base);
    assert.equal((await me(t.base, result.sid)).user.display_name, 'abc');
  }, { googleClient: fakeGoogle({ claims: { name: '   ', email: 'abc@example.com' } }) });
  await fixture(async (t) => {
    const result = await signIn(t.base);
    assert.equal((await me(t.base, result.sid)).user.display_name, 'abc');
  }, { googleClient: fakeGoogle({ claims: { name: undefined, email: 'abc@example.com' } }) });
  await fixture(async (t) => {
    const result = await signIn(t.base);
    assert.equal((await me(t.base, result.sid)).user.display_name, 'n'.repeat(40));
  }, { googleClient: fakeGoogle({ claims: { name: 'n'.repeat(60) } }) });
  await fixture(async (t) => {
    const result = await signIn(t.base);
    assert.equal((await me(t.base, result.sid)).user.display_name, 'l'.repeat(40));
  }, { googleClient: fakeGoogle({ claims: { name: '', email: 'l'.repeat(50) + '@example.com' } }) });
});

test('registration closed or stale invite blocks new Google users', async () => {
  for (const mode of ['closed', 'invite']) {
    await fixture(async (t) => {
      await setSettings(t.db, { registration: mode });
      const result = await signIn(t.base);
      assert.equal(result.location, '/login?error=REGISTRATION_CLOSED', mode);
      assert.equal(result.sid, null);
      assertClearsOAuth(result);
      assert.equal(countUsers(t.db), 0);
      // People who already have an account still get in.
      await createUser(t.db, { email: 'linked@example.com', displayName: 'Linked', googleSub: 'g-sub-1' });
      const existing = await signIn(t.base);
      assert.equal(existing.location, '/console');
      assert.ok(existing.sid);
    });
  }
});

test('linked Google account signs in', () => fixture(async (t) => {
  const user = await createUser(t.db, { email: 'old-address@example.com', displayName: 'Linked', password: PASSWORD, googleSub: 'g-sub-1' });
  const previous = `sid=${await createSession(t.db, user.id)}`;
  assert.ok((await me(t.base, previous)).user);
  const result = await signIn(t.base, { next: '/account#password' }, { extraCookie: previous });
  assert.equal(result.location, '/account#password');
  assert.equal((await me(t.base, result.sid)).user.id, user.id);
  assert.equal(countUsers(t.db), 1);
  // The session presented with the callback is rotated out.
  assert.equal((await me(t.base, previous)).user, null);
  // A normal Google sign-in is not audited.
  assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action IN ('user.register', 'auth.google_link', 'auth.failed')").get().n, 0);
}));

test('already linked account keeps its password and other sessions', () => fixture(async (t) => {
  const user = await createUser(t.db, { email: 'kept@example.com', displayName: 'Kept', password: PASSWORD, googleSub: 'g-sub-1' });
  const other = `sid=${await createSession(t.db, user.id)}`;
  const result = await signIn(t.base);
  assert.equal((await me(t.base, result.sid)).user.id, user.id);
  assert.equal((await me(t.base, result.sid)).user.has_password, true);
  assert.equal((await me(t.base, other)).user.id, user.id);
  assert.equal((await client(t.base).post('/api/v1/auth/login', { email: 'kept@example.com', password: PASSWORD })).status, 200);
}));

test('verified email links to an existing password account', () => fixture(async (t) => {
  const user = await createUser(t.db, { email: 'Nok@Example.com', displayName: 'Nok', password: PASSWORD });
  const result = await signIn(t.base);
  assert.equal(result.location, '/console');
  assert.equal((await me(t.base, result.sid)).user.id, user.id);
  assert.equal(t.db.prepare('SELECT google_sub FROM users WHERE id = ?').get(user.id).google_sub, 'g-sub-1');
  assert.equal(countUsers(t.db), 1);
  const audit = t.db.prepare("SELECT * FROM audit_log WHERE action = 'auth.google_link'").all();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].summary, 'ผูกบัญชี Google เข้ากับบัญชีเดิม (ลบรหัสผ่านเดิมและออกจากระบบทุกเครื่อง)');
  assert.equal(audit[0].actor_id, user.id);
  assert.equal(audit[0].target_id, user.id);
}, { googleClient: fakeGoogle({ claims: { email: 'nok@example.com' } }) }));

test('linking by email removes the old password', () => fixture(async (t) => {
  const user = await createUser(t.db, { email: 'Nok@Example.com', displayName: 'Nok', password: PASSWORD });
  const result = await signIn(t.base);
  assert.equal((await me(t.base, result.sid)).user.has_password, false);
  assert.equal(t.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id).password_hash, null);
  const login = await client(t.base).post('/api/v1/auth/login', { email: 'nok@example.com', password: PASSWORD });
  assert.equal(login.status, 401);
  assert.equal(login.body.error.code, 'BAD_CREDENTIALS');
  // Rule b2: Google has now verified the email; the account keeps its chosen name.
  const row = t.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  assert.ok(row.email_verified_at);
  assert.equal(row.needs_display_name, 0);
  assert.equal((await me(t.base, result.sid)).user.email_verified, true);
}, { googleClient: fakeGoogle({ claims: { email: 'nok@example.com' } }) }));

test('Google names drop emoji and fall back to the email', async () => {
  await fixture(async (t) => {
    const result = await signIn(t.base);
    assert.equal((await me(t.base, result.sid)).user.display_name, 'Nok Smith');
  }, { googleClient: fakeGoogle({ claims: { name: 'Nok 😀 Smith' } }) });
  await fixture(async (t) => {
    const result = await signIn(t.base);
    assert.equal((await me(t.base, result.sid)).user.display_name, 'nok s 99');
  }, { googleClient: fakeGoogle({ claims: { name: '😀🇹🇭', email: 'nok.s_99@example.com' } }) });
});

test('new Google account must pick a name and is verified', () => fixture(async (t) => {
  const result = await signIn(t.base);
  const body = await me(t.base, result.sid);
  assert.equal(body.user.needs_display_name, true);
  assert.equal(body.user.email_verified, true);
  assert.equal(body.user.display_name, 'New Person');
}));

test('linking a verified account keeps its password and sessions', () => fixture(async (t) => {
  const user = await createUser(t.db, { email: 'new@example.com', displayName: 'Verified', password: PASSWORD,
    emailVerifiedAt: new Date().toISOString() });
  const before = t.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id).password_hash;
  const a = client(t.base);
  assert.equal((await a.login('new@example.com')).status, 200);
  const result = await signIn(t.base);
  assert.equal(result.location, '/console');
  assert.equal((await me(t.base, result.sid)).user.id, user.id);
  const row = t.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  assert.equal(row.google_sub, 'g-sub-1');
  assert.equal(row.password_hash, before);
  assert.equal(row.needs_display_name, 0);
  assert.equal((await a.get('/api/v1/me')).body.user.id, user.id);
  assert.equal((await client(t.base).login('new@example.com')).status, 200);
  const audit = t.db.prepare("SELECT * FROM audit_log WHERE action = 'auth.google_link'").all();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].summary, 'ผูกบัญชี Google เข้ากับบัญชีเดิม (อีเมลยืนยันแล้ว เก็บรหัสผ่านไว้)');
}));

test('linking by email signs out every existing session', () => fixture(async (t) => {
  const user = await createUser(t.db, { email: 'nok@example.com', displayName: 'Nok', password: PASSWORD });
  const before = `sid=${await createSession(t.db, user.id)}`;
  assert.equal((await me(t.base, before)).user.id, user.id);
  const result = await signIn(t.base);
  assert.equal((await me(t.base, before)).user, null);
  assert.equal((await me(t.base, result.sid)).user.id, user.id);
}, { googleClient: fakeGoogle({ claims: { email: 'nok@example.com' } }) }));

test('unverified email is rejected', async () => {
  for (const emailVerified of [false, 'true', undefined]) {
    await fixture(async (t) => {
      const user = await createUser(t.db, { email: 'nok@example.com', displayName: 'Nok', password: PASSWORD });
      const linkAttempt = await signIn(t.base);
      assert.equal(linkAttempt.location, '/login?error=GOOGLE_EMAIL_UNVERIFIED', String(emailVerified));
      assert.equal(linkAttempt.sid, null);
      assert.equal(t.db.prepare('SELECT google_sub FROM users WHERE id = ?').get(user.id).google_sub, null);
      t.db.prepare("UPDATE users SET email = 'someone-else@example.com' WHERE id = ?").run(user.id);
      const createAttempt = await signIn(t.base);
      assert.equal(createAttempt.location, '/login?error=GOOGLE_EMAIL_UNVERIFIED');
      assert.equal(countUsers(t.db), 1);
    }, { googleClient: fakeGoogle({ claims: { email: 'nok@example.com', email_verified: emailVerified } }) });
  }
});

test('email bound to another Google account is rejected', () => fixture(async (t) => {
  const user = await createUser(t.db, { email: 'new@example.com', displayName: 'Other', password: PASSWORD, googleSub: 'other' });
  const result = await signIn(t.base);
  assert.equal(result.location, '/login?error=GOOGLE_ACCOUNT_MISMATCH');
  assert.equal(result.sid, null);
  assert.equal(t.db.prepare('SELECT google_sub FROM users WHERE id = ?').get(user.id).google_sub, 'other');
  assert.equal(countUsers(t.db), 1);
  // Also when the bound account is suspended: never overwrite the existing link.
  t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(user.id);
  assert.equal((await signIn(t.base)).location, '/login?error=GOOGLE_ACCOUNT_MISMATCH');
  assert.equal(t.db.prepare('SELECT google_sub FROM users WHERE id = ?').get(user.id).google_sub, 'other');
}));

test('deleted accounts are not revived', async () => {
  await fixture(async (t) => {
    const user = await createUser(t.db, { email: 'gone@example.com', displayName: 'Gone', googleSub: 'g-sub-1' });
    t.db.prepare("UPDATE users SET status = 'deleted', deleted_at = '2026-01-01' WHERE id = ?").run(user.id);
    const result = await signIn(t.base);
    assert.equal(result.status, 302);
    assert.equal(result.location, '/login?error=ACCOUNT_DELETED');
    assert.equal(result.sid, null);
    assert.equal(countUsers(t.db), 1);
    assert.equal(t.db.prepare('SELECT status FROM users WHERE id = ?').get(user.id).status, 'deleted');
  });
  await fixture(async (t) => {
    const user = await createUser(t.db, { email: 'New@Example.com', displayName: 'Gone', password: PASSWORD });
    t.db.prepare("UPDATE users SET status = 'deleted', deleted_at = '2026-01-01' WHERE id = ?").run(user.id);
    const result = await signIn(t.base);
    assert.equal(result.location, '/login?error=ACCOUNT_DELETED');
    assert.equal(countUsers(t.db), 1);
    const row = t.db.prepare('SELECT status, google_sub FROM users WHERE id = ?').get(user.id);
    assert.equal(row.status, 'deleted');
    assert.equal(row.google_sub, null);
  });
});

test('suspended accounts cannot use Google', async () => {
  for (const [status, linked] of [['suspended', false], ['banned', false], ['suspended', true]]) {
    await fixture(async (t) => {
      const user = await createUser(t.db, { email: 'new@example.com', displayName: 'Sus', password: PASSWORD, googleSub: linked ? 'g-sub-1' : null });
      t.db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, user.id);
      t.db.prepare(`INSERT INTO suspensions (user_id, kind, reason_code, until, created_by, created_at)
        VALUES (?, ?, 'spam', '2999-01-01T00:00:00.000Z', 'x', '2026-01-01')`).run(user.id, status === 'banned' ? 'ban' : 'suspend');
      const result = await signIn(t.base, { entry: 'admin' });
      assert.equal(result.location, '/admin/login?error=SUSPENDED', `${status} linked=${linked}`);
      assert.equal(result.sid, null);
      assert.equal(t.db.prepare('SELECT google_sub FROM users WHERE id = ?').get(user.id).google_sub, linked ? 'g-sub-1' : null);
    });
  }
  // An expired suspension lifts itself, exactly like password login.
  await fixture(async (t) => {
    const user = await createUser(t.db, { email: 'new@example.com', displayName: 'Back', googleSub: 'g-sub-1' });
    t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(user.id);
    t.db.prepare(`INSERT INTO suspensions (user_id, kind, reason_code, until, created_by, created_at)
      VALUES (?, 'suspend', 'spam', '2000-01-01T00:00:00.000Z', 'x', '2000-01-01')`).run(user.id);
    assert.equal((await signIn(t.base)).location, '/console');
  });
});

test('bad id_token claims are rejected', async () => {
  const past = Math.floor(Date.now() / 1000) - 10;
  const cases = [
    { nonce: 'wrong-nonce' }, { aud: 'someone-else.apps.googleusercontent.com' }, { aud: ['test-client.apps.googleusercontent.com'] },
    { iss: 'https://evil.example' }, { exp: past }, { exp: String(Math.floor(Date.now() / 1000) + 3600) },
    { sub: undefined }, { sub: '' }, { email: undefined }, { email: 'not-an-email' },
  ];
  for (const claims of cases) {
    await fixture(async (t) => {
      const result = await signIn(t.base);
      assert.equal(result.location, '/login?error=GOOGLE_FAILED', JSON.stringify(claims));
      assert.equal(result.sid, null);
      assert.equal(countUsers(t.db), 0);
    }, { googleClient: fakeGoogle({ claims }) });
  }
  // Both issuer spellings Google documents are accepted.
  await fixture(async (t) => {
    assert.equal((await signIn(t.base)).location, '/console');
  }, { googleClient: fakeGoogle({ claims: { iss: 'accounts.google.com' } }) });
  // A token that is not a JWT at all.
  const broken = { ...fakeGoogle(), exchangeCode: async () => ({ id_token: 'not-a-jwt' }) };
  await fixture(async (t) => {
    assert.equal((await signIn(t.base)).location, '/login?error=GOOGLE_FAILED');
  }, { googleClient: broken });
});

test('state mismatch, missing cookie, Google error and exchange failure fail safely', async () => {
  await fixture(async (t) => {
    const start = await startFlow(t.base);
    const mismatch = await callback(t.base, { cookie: start.cookie, state: 'not-the-state' });
    assert.equal(mismatch.location, '/login?error=GOOGLE_FAILED');
    assertClearsOAuth(mismatch);
    assert.equal((await callback(t.base, { state: start.state })).location, '/login?error=GOOGLE_FAILED');
    assert.equal((await callback(t.base, { cookie: start.cookie })).location, '/login?error=GOOGLE_FAILED');
    assert.equal((await callback(t.base, { cookie: start.cookie, state: start.state, code: '' })).location, '/login?error=GOOGLE_FAILED');
    assert.equal((await callback(t.base, { cookie: 'g_oauth=%%%garbage', state: start.state })).location, '/login?error=GOOGLE_FAILED');
    assert.equal((await callback(t.base, { cookie: encodeCookie(['array']), state: start.state })).location, '/login?error=GOOGLE_FAILED');
    const cancelled = await callback(t.base, { cookie: start.cookie, state: start.state, error: 'access_denied' });
    assert.equal(cancelled.location, '/login?error=GOOGLE_CANCELLED');
    assertClearsOAuth(cancelled);
    assert.equal((await callback(t.base, { cookie: start.cookie, state: start.state, error: 'server_error' })).location, '/login?error=GOOGLE_FAILED');
    const admin = await startFlow(t.base, { entry: 'admin' });
    assert.equal((await callback(t.base, { cookie: admin.cookie, state: 'nope' })).location, '/admin/login?error=GOOGLE_FAILED');
    for (const result of [mismatch, cancelled]) assert.equal(result.sid, null);
    assert.equal(countUsers(t.db), 0);
  });
  await fixture(async (t) => {
    const result = await signIn(t.base);
    assert.equal(result.location, '/login?error=GOOGLE_FAILED');
    assert.equal(result.sid, null);
    assertClearsOAuth(result);
  }, { googleClient: fakeGoogle({ fail: true }) });
});

test('g_oauth older than 10 minutes is rejected', () => fixture(async (t) => {
  const start = await startFlow(t.base);
  const saved = decodeCookie(start.cookie);
  const old = await callback(t.base, { cookie: encodeCookie({ ...saved, iat: Date.now() - 11 * 60000 }), state: start.state });
  assert.equal(old.location, '/login?error=GOOGLE_FAILED');
  assert.equal(old.sid, null);
  const future = await callback(t.base, { cookie: encodeCookie({ ...saved, iat: Date.now() + 60 * 60000 }), state: start.state });
  assert.equal(future.location, '/login?error=GOOGLE_FAILED');
  assert.equal(countUsers(t.db), 0);
}));

test('admin entry sends non-admins back to the admin login', () => fixture(async (t) => {
  await createUser(t.db, { email: 'member@example.com', displayName: 'Member', googleSub: 'g-sub-1' });
  const member = await signIn(t.base, { entry: 'admin', next: '/admin/users' });
  assert.equal(member.location, '/admin/login');
  assert.ok(member.sid, 'the member is still signed in so the page can explain the missing permission');
  t.db.prepare("UPDATE users SET role = 'admin' WHERE google_sub = 'g-sub-1'").run();
  assert.equal((await signIn(t.base, { entry: 'admin' })).location, '/admin');
  assert.equal((await signIn(t.base, { entry: 'admin', next: '/admin/users?role=admin' })).location, '/admin/users?role=admin');
  assert.equal((await signIn(t.base, { entry: 'admin', next: '/admin/login' })).location, '/admin');
  assert.equal((await signIn(t.base, { entry: 'nonsense' })).location, '/console');
}));

test('external next falls back to the default', () => fixture(async (t) => {
  const start = await startFlow(t.base, { next: 'https://evil.example' });
  assert.equal(decodeCookie(start.cookie).next, '/console');
  assert.equal((await callback(t.base, { cookie: start.cookie, state: start.state })).location, '/console');
  const again = await startFlow(t.base, { next: '/console' });
  const tampered = encodeCookie({ ...decodeCookie(again.cookie), next: '//evil.example' });
  assert.equal((await callback(t.base, { cookie: tampered, state: again.state })).location, '/console');
  const admin = await startFlow(t.base, { next: '/admin', entry: 'admin' });
  const tamperedEntry = encodeCookie({ ...decodeCookie(admin.cookie), next: 'https://evil.example' });
  t.db.prepare("UPDATE users SET role = 'admin' WHERE google_sub = 'g-sub-1'").run();
  assert.equal((await callback(t.base, { cookie: tamperedEntry, state: admin.state })).location, '/admin');
}));

test('callback clears g_oauth', () => fixture(async (t) => {
  const ok = await signIn(t.base);
  assert.equal(ok.location, '/console');
  assertClearsOAuth(ok);
  assert.equal(ok.setCookies.length, 2);
  const failed = await callback(t.base, { state: 'x' });
  assertClearsOAuth(failed);
  assert.equal(failed.setCookies.length, 1);
}));

test('cross-site requests are still rejected outside the callback', () => fixture(async (t) => {
  const crossSite = { 'Sec-Fetch-Site': 'cross-site' };
  const meResponse = await fetch(`${t.base}/api/v1/me`, { headers: crossSite });
  assert.equal(meResponse.status, 403);
  assert.equal((await meResponse.json()).error.code, 'ORIGIN_DENIED');
  const start = await fetch(`${t.base}/api/v1/auth/google/start`, { headers: crossSite, redirect: 'manual' });
  assert.equal(start.status, 403);
  const post = await fetch(`${t.base}/api/v1/auth/google/callback`, { method: 'POST', headers: crossSite, redirect: 'manual' });
  assert.equal(post.status, 403);
  const lookalike = await fetch(`${t.base}/api/v1/auth/google/callback/extra`, { headers: crossSite, redirect: 'manual' });
  assert.equal(lookalike.status, 403);
  // The callback itself is reachable from Google's cross-site redirect.
  assert.equal((await signIn(t.base)).status, 302);
}));

test('Google flow is rate limited per IP', () => fixture(async (t) => {
  for (let i = 0; i < 30; i++) assert.equal((await startFlow(t.base)).status, 302);
  const limited = await startFlow(t.base);
  assert.equal(limited.location, '/login?error=RATE_LIMITED');
  assert.equal(limited.cookie, null);
  assert.equal((await startFlow(t.base, { entry: 'admin' })).location, '/admin/login?error=RATE_LIMITED');
  for (let i = 0; i < 30; i++) assert.equal((await callback(t.base, { state: 'x' })).location, '/login?error=GOOGLE_FAILED');
  assert.equal((await callback(t.base, { state: 'x' })).location, '/login?error=RATE_LIMITED');
}));

test('Google sign-in works during maintenance mode', () => fixture(async (t) => {
  await setSettings(t.db, { maintenance: true });
  assert.equal((await signIn(t.base)).location, '/console');
}));

test('real client sends the secret only in the token request body', async () => {
  const requests = [];
  const stub = async (url, init) => {
    requests.push({ url: String(url), init });
    return new Response(JSON.stringify({ id_token: 'header.payload.sig', access_token: 'at' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const google = createGoogleClient({ clientId: 'cid', clientSecret: 'test-secret-xyz', redirectUri: REDIRECT_URI }, { fetchImpl: stub });
  assert.equal(google.clientId, 'cid');
  const url = new URL(google.authorizationUrl({ state: 's1', nonce: 'n1', codeChallenge: 'c1' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: 'cid', redirect_uri: REDIRECT_URI, response_type: 'code', scope: 'openid email profile',
    state: 's1', nonce: 'n1', code_challenge: 'c1', code_challenge_method: 'S256', prompt: 'select_account',
  });
  assert.ok(!url.href.includes('test-secret-xyz'));
  assert.deepEqual(await google.exchangeCode({ code: 'the-code', codeVerifier: 'the-verifier' }), { id_token: 'header.payload.sig' });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://oauth2.googleapis.com/token');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(new Headers(requests[0].init.headers).get('content-type'), 'application/x-www-form-urlencoded');
  assert.ok(requests[0].init.signal instanceof AbortSignal);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(String(requests[0].init.body))), {
    grant_type: 'authorization_code', code: 'the-code', code_verifier: 'the-verifier',
    client_id: 'cid', client_secret: 'test-secret-xyz', redirect_uri: REDIRECT_URI,
  });
  for (const [status, body] of [[400, { error: 'invalid_grant' }], [200, { access_token: 'only' }], [200, { id_token: 42 }]]) {
    const bad = createGoogleClient({ clientId: 'cid', clientSecret: 'test-secret-xyz', redirectUri: REDIRECT_URI },
      { fetchImpl: async () => new Response(JSON.stringify(body), { status }) });
    await assert.rejects(bad.exchangeCode({ code: 'c', codeVerifier: 'v' }), (error) => !String(error.message).includes('test-secret-xyz'));
  }
  const notJson = createGoogleClient({ clientId: 'cid', clientSecret: 'x', redirectUri: REDIRECT_URI },
    { fetchImpl: async () => new Response('<html>', { status: 200 }) });
  await assert.rejects(notJson.exchangeCode({ code: 'c', codeVerifier: 'v' }));
  const hanging = createGoogleClient({ clientId: 'cid', clientSecret: 'x', redirectUri: REDIRECT_URI },
    { fetchImpl: async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); } });
  await assert.rejects(hanging.exchangeCode({ code: 'c', codeVerifier: 'v' }));
  assert.equal(createGoogleClient({ clientId: '', clientSecret: 'x', redirectUri: REDIRECT_URI }), null);
  assert.equal(createGoogleClient({ clientId: 'cid', clientSecret: '', redirectUri: REDIRECT_URI }), null);
});

test('config reads Google settings with a safe default redirect', () => {
  assert.deepEqual(readConfig({}).google, { clientId: '', clientSecret: '', redirectUri: REDIRECT_URI });
  const config = readConfig({ GOOGLE_CLIENT_ID: ' id ', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_REDIRECT_URI: 'https://maze.example/api/v1/auth/google/callback' });
  assert.deepEqual(config.google, { clientId: 'id', clientSecret: 'secret', redirectUri: 'https://maze.example/api/v1/auth/google/callback' });
  assert.throws(() => readConfig({ GOOGLE_REDIRECT_URI: 'not a url' }), /GOOGLE_REDIRECT_URI/);
  assert.throws(() => readConfig({ GOOGLE_REDIRECT_URI: 'javascript:alert(1)' }), /GOOGLE_REDIRECT_URI/);
});

test('secrets never leak', async () => {
  let nonce = null;
  let claims = {};
  const tokens = [];
  const stub = async () => {
    const idToken = fakeIdToken({
      iss: 'https://accounts.google.com', aud: 'cid', exp: Math.floor(Date.now() / 1000) + 3600, sub: 'g-sub-1',
      email: 'leak@example.com', email_verified: true, name: 'Leak', nonce, ...claims,
    });
    tokens.push(idToken);
    return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
  };
  const google = createGoogleClient({ clientId: 'cid', clientSecret: 'test-secret-xyz', redirectUri: REDIRECT_URI }, { fetchImpl: stub });
  const logged = [];
  const originals = { log: console.log, error: console.error, warn: console.warn };
  for (const name of Object.keys(originals)) console[name] = (...args) => { logged.push(args.map(String).join(' ')); };
  try {
    await fixture(async (t) => {
      const responses = [];
      const flow = async () => {
        const start = await startFlow(t.base);
        nonce = new URL(start.location).searchParams.get('nonce');
        responses.push(start.location, start.body, ...start.setCookies);
        const done = await callback(t.base, { cookie: start.cookie, state: start.state });
        responses.push(done.location, done.body, ...done.setCookies);
        if (done.sid) responses.push(JSON.stringify(await me(t.base, done.sid)));
        return done;
      };
      assert.equal((await flow()).location, '/console'); // created
      await createUser(t.db, { email: 'link@example.com', displayName: 'Link', password: PASSWORD });
      claims = { sub: 'g-sub-2', email: 'link@example.com' };
      assert.equal((await flow()).location, '/console'); // linked
      claims = { email_verified: false };
      assert.equal((await flow()).location, '/login?error=GOOGLE_EMAIL_UNVERIFIED');
      claims = { nonce: 'bad' };
      assert.equal((await flow()).location, '/login?error=GOOGLE_FAILED');
      const audit = t.db.prepare('SELECT * FROM audit_log').all().map((row) => Object.values(row).join('|')).join('\n');
      const haystack = [...responses, audit, ...logged].join('\n');
      for (const secret of ['fake-code', 'g-sub-1', 'g-sub-2', 'test-secret-xyz', ...tokens]) {
        assert.ok(!haystack.includes(secret), `leaked ${secret.slice(0, 12)}`);
      }
      assert.ok(audit.includes('auth.google_link'));
    }, { googleClient: google });
  } finally {
    Object.assign(console, originals);
  }
});

test('Google users appear in admin lists without their subject', () => fixture(async (t) => {
  const result = await signIn(t.base);
  const owner = await makeUser(t.db, 'owner', { role: 'admin', isOwner: true });
  const c = client(t.base);
  await c.login(owner.email);
  const list = await c.get('/api/v1/admin/users?page_size=50');
  const google = list.body.items.find((u) => u.email === 'new@example.com');
  assert.equal(google.has_password, false);
  assert.ok(!JSON.stringify(list.body).includes('g-sub-1'));
  assert.ok(result.sid);
}));
