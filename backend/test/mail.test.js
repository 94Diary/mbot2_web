import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGmailMailer } from '../src/mail/mailer.js';

const MAIL = { user: 'team@gmail.com', password: 'abcdefghijklmnop', fromName: 'mBot2 Maze Ops' };

function fakeTransport({ fail = false } = {}) {
  const calls = { options: null, messages: [] };
  const createTransport = (options) => {
    calls.options = options;
    return {
      async sendMail(message) {
        calls.messages.push(message);
        if (fail) throw Object.assign(new Error(`Invalid login for ${options.auth.user} ${options.auth.pass}`), { code: 'EAUTH' });
        return { messageId: 'x' };
      },
    };
  };
  return { calls, createTransport };
}

test('not configured returns null', () => {
  const { calls, createTransport } = fakeTransport();
  assert.equal(createGmailMailer({ ...MAIL, user: '' }, { createTransport }), null);
  assert.equal(createGmailMailer({ ...MAIL, password: '' }, { createTransport }), null);
  assert.equal(createGmailMailer({ user: '', password: '', fromName: 'x' }, { createTransport }), null);
  assert.equal(calls.options, null);
});

test('uses Gmail SMTP over TLS', async () => {
  const { calls, createTransport } = fakeTransport();
  const mailer = createGmailMailer(MAIL, { createTransport });
  assert.ok(mailer);
  assert.deepEqual(calls.options, {
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: 'team@gmail.com', pass: 'abcdefghijklmnop' },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  const result = await mailer.send({ to: 'nok@example.com', subject: 'หัวเรื่อง', text: 'เนื้อหา', html: '<p>เนื้อหา</p>' });
  assert.equal(result, undefined);
  assert.deepEqual(calls.messages, [{
    from: { name: 'mBot2 Maze Ops', address: 'team@gmail.com' },
    to: 'nok@example.com', subject: 'หัวเรื่อง', text: 'เนื้อหา', html: '<p>เนื้อหา</p>',
  }]);
});

test('send rejects when transport fails and never prints the password', async () => {
  const { createTransport } = fakeTransport({ fail: true });
  const printed = [];
  const originals = {};
  for (const name of ['log', 'error', 'warn', 'info']) {
    originals[name] = console[name];
    console[name] = (...args) => printed.push(args.map(String).join(' '));
  }
  try {
    const mailer = createGmailMailer(MAIL, { createTransport });
    await assert.rejects(mailer.send({ to: 'nok@example.com', subject: 's', text: 't', html: 'h' }), { code: 'EAUTH' });
  } finally {
    Object.assign(console, originals);
  }
  for (const line of printed) assert.equal(line.includes(MAIL.password), false);
});
