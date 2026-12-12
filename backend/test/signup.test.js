import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUser } from '../src/auth/users.js';
import { client, codeFrom, fakeMailer, makeUser, setSettings, startTestApp } from './helpers.js';

const SEND = '/api/v1/auth/signup/send-code';
const VERIFY = '/api/v1/auth/signup/verify-code';
const COMPLETE = '/api/v1/auth/signup/complete';
const NEW_PASSWORD = 'maze-runner-8';

async function fixture(fn, options = {}) {
  const mailer = Object.hasOwn(options, 'mailer') ? options.mailer : fakeMailer();
  const t = await startTestApp({ ...options, mailer });
  try { await fn({ ...t, mailer }); } finally { await t.close(); }
}

const row = (db, email) => db.prepare('SELECT * FROM email_signups WHERE email = ?').get(email);
const ago = (ms) => new Date(Date.now() - ms).toISOString();
/** A 6-digit code that is not the real one. */
const wrongCode = (real) => (real === '000000' ? '111111' : '000000');

async function verifiedToken(t, email = 'nok@example.com') {
  const c = client(t.base);
  assert.equal((await c.post(SEND, { email })).status, 200);
  const res = await c.post(VERIFY, { email, code: codeFrom(t.mailer.sent.at(-1)) });
  assert.equal(res.status, 200);
  return res.body.signup_token;
}

test('full email sign-up creates a verified account that must pick a name', () => fixture(async (t) => {
  const c = client(t.base);
  const sent = await c.post(SEND, { email: '  Nok@Example.com ' });
  assert.equal(sent.status, 200);
  assert.deepEqual(sent.body, { email: 'nok@example.com', expires_in_s: 600, resend_after_s: 60 });
  assert.equal(t.mailer.sent.length, 1);
  const mail = t.mailer.sent[0];
  assert.equal(mail.to, 'nok@example.com');
  assert.equal(mail.subject, 'รหัสยืนยันการสมัครสมาชิก mBot2 Maze Ops');
  const code = codeFrom(mail);
  assert.equal(mail.subject.includes(code), false);
  assert.ok(mail.html.includes(code));

  const verified = await c.post(VERIFY, { email: 'nok@example.com', code });
  assert.equal(verified.status, 200);
  assert.match(verified.body.signup_token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(Date.parse(verified.body.expires_at) > Date.now() + 29 * 60000);
  assert.deepEqual(Object.keys(verified.body).sort(), ['expires_at', 'signup_token']);

  const done = await c.post(COMPLETE, { signup_token: verified.body.signup_token, password: NEW_PASSWORD });
  assert.equal(done.status, 201);
  assert.match(done.headers.get('set-cookie'), /^sid=.+HttpOnly; SameSite=Lax/);
  const { user } = done.body;
  assert.equal(user.email, 'nok@example.com');
  assert.equal(user.display_name, 'nok');
  assert.equal(user.email_verified, true);
  assert.equal(user.needs_display_name, true);
  assert.equal(user.has_password, true);
  assert.equal(user.role, 'member');
  assert.ok(done.body.permissions.includes('console.use'));
  assert.equal((await c.get('/api/v1/me')).body.user.id, user.id);
  assert.equal(await t.db.prepare('SELECT COUNT(*) AS n FROM email_signups').get().n, 0);
  const audit = await t.db.prepare("SELECT * FROM audit_log WHERE action = 'user.register' AND target_id = ?").get(user.id);
  assert.equal(audit.summary, 'สมัครสมาชิก nok (อีเมล)');
  assert.equal(audit.actor_id, user.id);
  const login = await client(t.base).post('/api/v1/auth/login', { email: 'nok@example.com', password: NEW_PASSWORD });
  assert.equal(login.status, 200);
}));

test('send-code does not reveal existing accounts', () => fixture(async (t) => {
  await makeUser(t.db, 'active');
  const gone = await makeUser(t.db, 'gone');
  await t.db.prepare("UPDATE users SET status = 'deleted', deleted_at = ? WHERE id = ?").run(new Date().toISOString(), gone.id);
  await createUser(t.db, { email: 'google@test.local', displayName: 'G', password: null, googleSub: 'sub-1' });

  const fresh = await client(t.base).post(SEND, { email: 'fresh@test.local' });
  const shape = (res) => ({ status: res.status, body: { ...res.body, email: '<email>' }, type: res.headers.get('content-type') });
  for (const email of ['active@test.local', 'GONE@test.local', 'google@test.local']) {
    const res = await client(t.base).post(SEND, { email });
    assert.deepEqual(shape(res), shape(fresh), email);
    assert.equal(res.body.email, email.toLowerCase());
    const mail = t.mailer.sent.at(-1);
    assert.equal(mail.to, email.toLowerCase());
    assert.equal(mail.subject, 'มีคนขอสมัครสมาชิก mBot2 Maze Ops ด้วยอีเมลของคุณ');
    assert.doesNotMatch(mail.text, /\d{6}/);
    assert.doesNotMatch(mail.html, /\d{6}/);
    const decoy = await row(t.db, email.toLowerCase());
    assert.deepEqual(Object.keys(decoy).sort(), Object.keys(await row(t.db, 'fresh@test.local')).sort());
    assert.match(decoy.code_hash, /^scrypt\$/);
    assert.equal(decoy.attempts, 0);
  }
  assert.equal(t.mailer.sent[0].subject, 'รหัสยืนยันการสมัครสมาชิก mBot2 Maze Ops');
}));

test('existing-account row fails exactly like a new one', () => fixture(async (t) => {
  await makeUser(t.db, 'taken');
  const c = client(t.base);
  await c.post(SEND, { email: 'fresh@test.local' });
  const real = codeFrom(t.mailer.sent[0]);
  await c.post(SEND, { email: 'taken@test.local' });
  const errors = {};
  for (const email of ['fresh@test.local', 'taken@test.local']) {
    errors[email] = [];
    for (let i = 0; i < 5; i++) {
      const res = await c.post(VERIFY, { email, code: wrongCode(real) });
      errors[email].push({ status: res.status, error: res.body.error });
    }
  }
  assert.deepEqual(errors['taken@test.local'], errors['fresh@test.local']);
  const fresh = errors['fresh@test.local'];
  assert.deepEqual(fresh.map((e) => e.error.attempts_left), [4, 3, 2, 1, undefined]);
  assert.deepEqual(fresh.slice(0, 4).map((e) => e.error.code), Array(4).fill('INVALID_CODE'));
  assert.deepEqual(fresh[0], { status: 400, error: { code: 'INVALID_CODE', message: 'รหัสไม่ถูกต้อง เหลือโอกาสอีก 4 ครั้ง',
    attempts_left: 4, fields: { code: 'รหัสไม่ถูกต้อง เหลือโอกาสอีก 4 ครั้ง' } } });
  assert.deepEqual(fresh[4], { status: 400, error: { code: 'CODE_ATTEMPTS_EXCEEDED', message: 'ใส่รหัสผิดครบ 5 ครั้งแล้ว กดส่งรหัสอีกครั้ง' } });
  const sixth = await c.post(VERIFY, { email: 'fresh@test.local', code: real });
  assert.equal(sixth.status, 400);
  assert.equal(sixth.body.error.code, 'CODE_ATTEMPTS_EXCEEDED');
  assert.equal((await row(t.db, 'fresh@test.local')).attempts, 5);
}));

test('parallel verify attempts never exceed five', () => fixture(async (t) => {
  const c = client(t.base);
  await c.post(SEND, { email: 'race@test.local' });
  const real = codeFrom(t.mailer.sent[0]);
  const results = await Promise.all(Array.from({ length: 10 }, () => c.post(VERIFY, { email: 'race@test.local', code: wrongCode(real) })));
  const codes = results.map((r) => r.body.error?.code);
  assert.ok(results.every((r) => r.status === 400), JSON.stringify(results.map((r) => r.status)));
  assert.equal(codes.filter((code) => code === 'INVALID_CODE').length, 4);
  assert.equal(codes.filter((code) => code === 'CODE_ATTEMPTS_EXCEEDED').length, 6);
  assert.equal((await row(t.db, 'race@test.local')).attempts, 5);
}));

test('resend cooldown and reset', () => fixture(async (t) => {
  const c = client(t.base);
  assert.equal((await c.post(SEND, { email: 'again@test.local' })).status, 200);
  const first = codeFrom(t.mailer.sent[0]);
  await c.post(VERIFY, { email: 'again@test.local', code: wrongCode(first) });
  assert.equal((await row(t.db, 'again@test.local')).attempts, 1);

  const soon = await c.post(SEND, { email: 'again@test.local' });
  assert.equal(soon.status, 429);
  assert.equal(soon.body.error.code, 'RESEND_TOO_SOON');
  const wait = soon.body.error.retry_after_s;
  assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 60, String(wait));
  assert.equal(soon.headers.get('retry-after'), String(wait));
  assert.equal(soon.body.error.message, `ขอรหัสใหม่ได้อีกครั้งใน ${wait} วินาที`);
  assert.equal(t.mailer.sent.length, 1);

  await t.db.prepare('UPDATE email_signups SET sent_at = ? WHERE email = ?').run(ago(61000), 'again@test.local');
  assert.equal((await c.post(SEND, { email: 'again@test.local' })).status, 200);
  assert.equal(t.mailer.sent.length, 2);
  const second = codeFrom(t.mailer.sent[1]);
  assert.equal((await row(t.db, 'again@test.local')).attempts, 0);
  if (second !== first) {
    const old = await c.post(VERIFY, { email: 'again@test.local', code: first });
    assert.equal(old.body.error.code, 'INVALID_CODE');
  }
  assert.equal((await c.post(VERIFY, { email: 'again@test.local', code: second })).status, 200);
}));

test('expired code', () => fixture(async (t) => {
  const c = client(t.base);
  await c.post(SEND, { email: 'late@test.local' });
  const code = codeFrom(t.mailer.sent[0]);
  await t.db.prepare('UPDATE email_signups SET expires_at = ? WHERE email = ?').run(ago(1000), 'late@test.local');
  const res = await c.post(VERIFY, { email: 'late@test.local', code });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body.error, { code: 'CODE_EXPIRED', message: 'รหัสหมดอายุแล้ว กดส่งรหัสอีกครั้ง' });
  assert.equal((await row(t.db, 'late@test.local')).attempts, 0);
  const never = await c.post(VERIFY, { email: 'never@test.local', code: '123456' });
  assert.equal(never.status, 400);
  assert.equal(never.body.error.code, 'CODE_EXPIRED');
}));

test('bad code format does not consume attempts', () => fixture(async (t) => {
  const c = client(t.base);
  await c.post(SEND, { email: 'fmt@test.local' });
  const code = codeFrom(t.mailer.sent[0]);
  for (const bad of ['12a456', '12345', '1234567', '', 123456, null]) {
    const res = await c.post(VERIFY, { email: 'fmt@test.local', code: bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal(res.body.error.code, 'VALIDATION');
    assert.equal(res.body.error.fields.code, 'ใส่รหัส 6 หลัก');
  }
  assert.equal((await row(t.db, 'fmt@test.local')).attempts, 0);
  const spaced = ` ${code.slice(0, 3)} ${code.slice(3)} `;
  assert.equal((await c.post(VERIFY, { email: 'fmt@test.local', code: spaced })).status, 200);
}));

test('validation errors name the field', () => fixture(async (t) => {
  const c = client(t.base);
  for (const email of [undefined, 42, 'ford@', 'a b@test.local', `${'a'.repeat(250)}@x.co`]) {
    const send = await c.post(SEND, { email });
    assert.equal(send.status, 400, JSON.stringify(email));
    assert.deepEqual(send.body.error.fields, { email: 'อีเมลไม่ถูกต้อง' });
    const verify = await c.post(VERIFY, { email, code: '123456' });
    assert.equal(verify.status, 400);
    assert.deepEqual(verify.body.error.fields, { email: 'อีเมลไม่ถูกต้อง' });
  }
  assert.equal(t.mailer.sent.length, 0);
  const token = await verifiedToken(t);
  for (const password of [undefined, 12345678, 'sevench', 'x'.repeat(1025)]) {
    const res = await c.post(COMPLETE, { signup_token: token, password });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION');
    assert.deepEqual(res.body.error.fields, { password: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว' });
  }
  assert.ok(await t.db.prepare('SELECT 1 FROM email_signups WHERE token_hash IS NOT NULL').get());
  assert.equal((await c.post(COMPLETE, { signup_token: token, password: 'x'.repeat(1024) })).status, 201);
}));

test('token is single use and expires', () => fixture(async (t) => {
  const token = await verifiedToken(t, 'once@test.local');
  assert.equal((await client(t.base).post(COMPLETE, { signup_token: token, password: NEW_PASSWORD })).status, 201);
  const again = await client(t.base).post(COMPLETE, { signup_token: token, password: NEW_PASSWORD });
  assert.equal(again.status, 400);
  assert.deepEqual(again.body.error, { code: 'SIGNUP_TOKEN_INVALID', message: 'ขั้นตอนสมัครหมดอายุ เริ่มใหม่อีกครั้ง' });

  const stale = await verifiedToken(t, 'stale@test.local');
  await t.db.prepare('UPDATE email_signups SET token_expires_at = ? WHERE email = ?').run(ago(1000), 'stale@test.local');
  assert.equal((await client(t.base).post(COMPLETE, { signup_token: stale, password: NEW_PASSWORD })).body.error.code, 'SIGNUP_TOKEN_INVALID');
  for (const bad of ['x', 'y'.repeat(101), 42, undefined]) {
    const res = await client(t.base).post(COMPLETE, { signup_token: bad, password: NEW_PASSWORD });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'SIGNUP_TOKEN_INVALID');
  }
  assert.equal(await t.db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'stale@test.local'").get().n, 0);
}));

test('a second correct code replaces the earlier token', () => fixture(async (t) => {
  const c = client(t.base);
  await c.post(SEND, { email: 'twice@test.local' });
  const code = codeFrom(t.mailer.sent[0]);
  const first = (await c.post(VERIFY, { email: 'twice@test.local', code })).body.signup_token;
  const second = (await c.post(VERIFY, { email: 'twice@test.local', code })).body.signup_token;
  assert.notEqual(first, second);
  assert.equal((await c.post(COMPLETE, { signup_token: first, password: NEW_PASSWORD })).body.error.code, 'SIGNUP_TOKEN_INVALID');
  assert.equal((await c.post(COMPLETE, { signup_token: second, password: NEW_PASSWORD })).status, 201);
}));

test('email taken between verify and complete', () => fixture(async (t) => {
  const token = await verifiedToken(t, 'race@test.local');
  await createUser(t.db, { email: 'Race@test.local', displayName: 'Racer', password: null, googleSub: 'sub-race' });
  const res = await client(t.base).post(COMPLETE, { signup_token: token, password: NEW_PASSWORD });
  assert.equal(res.status, 409);
  assert.deepEqual(res.body.error, { code: 'EMAIL_TAKEN', message: 'อีเมลนี้มีบัญชีแล้ว ไปที่หน้าเข้าสู่ระบบ' });
  assert.equal(await row(t.db, 'race@test.local'), undefined);
  assert.equal(await t.db.prepare("SELECT COUNT(*) AS n FROM users WHERE lower(email) = 'race@test.local'").get().n, 1);
}));

test('mail failure does not leave a cooldown', async () => {
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.map(String).join(' '));
  let db;
  try {
    await fixture(async (t) => {
      db = t.db;
      const res = await client(t.base).post(SEND, { email: 'bounce@test.local' });
      assert.equal(res.status, 502);
      assert.deepEqual(res.body.error, { code: 'EMAIL_SEND_FAILED', message: 'ส่งอีเมลไม่สำเร็จ ลองใหม่อีกครั้งในอีกสักครู่' });
      assert.equal(await row(t.db, 'bounce@test.local'), undefined);
    }, { mailer: fakeMailer({ fail: true }) });
  } finally { console.error = original; }
  assert.ok(logged.some((line) => line.includes('EAUTH')));
  assert.equal(logged.some((line) => line.includes('bounce@test.local')), false);
  await fixture(async (t) => {
    assert.equal((await client(t.base).post(SEND, { email: 'bounce@test.local' })).status, 200);
    assert.equal(t.mailer.sent.length, 1);
  }, { db });
});

test('email sign-up not configured', () => fixture(async (t) => {
  const res = await client(t.base).post(SEND, { email: 'nomail@test.local' });
  assert.equal(res.status, 503);
  assert.deepEqual(res.body.error, { code: 'EMAIL_NOT_CONFIGURED',
    message: 'เว็บนี้ยังไม่ได้ตั้งค่าการส่งอีเมล สมัครด้วย Google หรือติดต่อผู้ดูแล' });
  assert.equal(await row(t.db, 'nomail@test.local'), undefined);
}, { mailer: null }));

test('registration closed', () => fixture(async (t) => {
  const token = await verifiedToken(t, 'closed@test.local');
  for (const mode of ['closed', 'invite']) {
    await setSettings(t.db, { registration: mode });
    for (const [path, body] of [[SEND, { email: 'other@test.local' }], [COMPLETE, { signup_token: token, password: NEW_PASSWORD }]]) {
      const res = await client(t.base).post(path, body);
      assert.equal(res.status, 403);
      assert.deepEqual(res.body.error, { code: 'REGISTRATION_CLOSED', message: 'ตอนนี้ปิดรับสมัครสมาชิก' });
    }
  }
  assert.equal(t.mailer.sent.length, 1);
  assert.equal(await t.db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'closed@test.local'").get().n, 0);
}));

test('rate limits', () => fixture(async (t) => {
  const c = client(t.base);
  for (let i = 0; i < 5; i++) {
    assert.equal((await c.post(SEND, { email: 'Spam@test.local' })).status, 200);
    await t.db.prepare('UPDATE email_signups SET sent_at = ? WHERE email = ?').run(ago(61000), 'spam@test.local');
  }
  const sixth = await c.post(SEND, { email: 'spam@test.local' });
  assert.equal(sixth.status, 429);
  assert.equal(sixth.body.error.code, 'RATE_LIMITED');
  assert.ok(Number(sixth.headers.get('retry-after')) > 0);
  assert.equal(t.mailer.sent.length, 5);
  // The IP budget (10/hour) is shared across emails.
  for (let i = 0; i < 5; i++) assert.equal((await c.post(SEND, { email: `ip${i}@test.local` })).status, 200);
  assert.equal((await c.post(SEND, { email: 'ip-last@test.local' })).body.error.code, 'RATE_LIMITED');
  // Completing is limited per IP too (10/hour), before the token is looked at.
  for (let i = 0; i < 10; i++) assert.equal((await c.post(COMPLETE, {})).status, 400);
  assert.equal((await c.post(COMPLETE, {})).body.error.code, 'RATE_LIMITED');
}));

test('verify is limited per email', () => fixture(async (t) => {
  const c = client(t.base);
  for (let i = 0; i < 15; i++) assert.equal((await c.post(VERIFY, { email: 'v@test.local', code: '123456' })).status, 400);
  assert.equal((await c.post(VERIFY, { email: 'V@test.local', code: '123456' })).body.error.code, 'RATE_LIMITED');
}));

test('secrets never leak', async () => {
  const printed = [];
  const originals = {};
  for (const name of ['log', 'error', 'warn', 'info']) {
    originals[name] = console[name];
    console[name] = (...args) => printed.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  }
  let code;
  let token;
  let completeText;
  let audits;
  let signup;
  try {
    await fixture(async (t) => {
      const c = client(t.base);
      await c.post(SEND, { email: 'quiet@test.local' });
      code = codeFrom(t.mailer.sent[0]);
      signup = await row(t.db, 'quiet@test.local');
      const verified = await c.post(VERIFY, { email: 'quiet@test.local', code });
      token = verified.body.signup_token;
      signup = await row(t.db, 'quiet@test.local');
      const done = await c.post(COMPLETE, { signup_token: token, password: NEW_PASSWORD });
      assert.equal(done.status, 201);
      completeText = JSON.stringify(done.body);
      audits = JSON.stringify(await t.db.prepare('SELECT * FROM audit_log').all());
    });
  } finally { Object.assign(console, originals); }
  assert.match(signup.code_hash, /^scrypt\$/);
  assert.match(signup.token_hash, /^[0-9a-f]{64}$/);
  assert.equal(signup.code_hash.includes(code), false);
  for (const secret of [code, token, NEW_PASSWORD]) {
    assert.equal(completeText.includes(secret), false);
    assert.equal(audits.includes(secret), false);
    assert.equal(printed.some((line) => line.includes(secret)), false);
  }
});

test('stale rows are purged', () => fixture(async (t) => {
  await t.db.prepare('INSERT INTO email_signups (email, code_hash, sent_at, expires_at) VALUES (?, ?, ?, ?)')
    .run('old@test.local', 'scrypt$x$y', ago(25 * 3600000), ago(25 * 3600000 - 600000));
  await t.db.prepare('INSERT INTO email_signups (email, code_hash, sent_at, expires_at) VALUES (?, ?, ?, ?)')
    .run('recent@test.local', 'scrypt$x$y', ago(23 * 3600000), ago(23 * 3600000 - 600000));
  assert.equal((await client(t.base).post(SEND, { email: 'new@test.local' })).status, 200);
  assert.equal(await row(t.db, 'old@test.local'), undefined);
  assert.ok(await row(t.db, 'recent@test.local'));
  assert.ok(await row(t.db, 'new@test.local'));
}));

test('site title is escaped in the html email', () => fixture(async (t) => {
  await setSettings(t.db, { title: 'Maze <b>&</b>' });
  await client(t.base).post(SEND, { email: 'html@test.local' });
  const mail = t.mailer.sent[0];
  assert.equal(mail.subject, 'รหัสยืนยันการสมัครสมาชิก Maze <b>&</b>');
  assert.ok(mail.html.includes('Maze &lt;b&gt;&amp;&lt;/b&gt;'));
  assert.equal(mail.html.includes('<b>'), false);
  assert.equal(/<a\b|<img\b|https?:/i.test(mail.html + mail.text), false);
  assert.equal(mail.text, [
    `รหัสยืนยันของคุณคือ ${codeFrom(mail)}`,
    '',
    'ใส่รหัสนี้ในหน้าสมัครสมาชิก รหัสใช้ได้ 10 นาที',
    'ถ้าคุณไม่ได้สมัครสมาชิก Maze <b>&</b> ไม่ต้องทำอะไร อีเมลนี้จะไม่มีผลกับคุณ',
    'ห้ามบอกรหัสนี้กับใคร ทีมงานจะไม่ขอรหัสนี้จากคุณ',
  ].join('\n'));
}));

test('existing-account email text', () => fixture(async (t) => {
  await makeUser(t.db, 'has');
  await client(t.base).post(SEND, { email: 'has@test.local' });
  assert.equal(t.mailer.sent[0].text, [
    'มีการขอสมัครสมาชิกด้วยอีเมลนี้ แต่อีเมลนี้มีบัญชีใน mBot2 Maze Ops อยู่แล้ว',
    'เข้าสู่ระบบได้ที่หน้าเข้าสู่ระบบของเว็บ ด้วยวิธีที่ใช้ตอนสมัคร (Google หรืออีเมลและรหัสผ่าน)',
    'ถ้าคุณไม่ได้ทำรายการนี้ ไม่ต้องทำอะไร บัญชีของคุณยังปลอดภัย',
  ].join('\n'));
  // Existing accounts keep their password; nothing about them changes.
  assert.equal((await client(t.base).login('has@test.local')).status, 200);
}));

test('email sign-up prefills a valid name from dots and underscores', () => fixture(async (t) => {
  for (const [email, name] of [['nok.s_99@example.com', 'nok s 99'], ['___@example.com', 'สมาชิก']]) {
    const token = await verifiedToken(t, email);
    const res = await client(t.base).post(COMPLETE, { signup_token: token, password: NEW_PASSWORD });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.display_name, name);
  }
}));
