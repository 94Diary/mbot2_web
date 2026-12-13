import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ACTION_GROUPS, ACTION_LABELS, GROUP_KEYS, actionsOf, collapseFailed, failedAccount, groupOf, labelOf, maskAccount,
} from '../src/admin/actions.js';

test('labels and groups', () => {
  assert.equal(labelOf('auth.failed'), 'เข้าสู่ระบบไม่สำเร็จ');
  assert.equal(labelOf('x.y'), 'อื่น ๆ');
  assert.equal(groupOf('role.change'), 'security');
  assert.equal(groupOf('user.profile'), null);
  assert.deepEqual(GROUP_KEYS, ['important', 'security', 'users', 'system']);
});

test('actionsOf important is the union of the three groups', () => {
  const important = actionsOf('important');
  assert.equal(important.length, 17);
  assert.deepEqual([...important].sort(), [...ACTION_GROUPS.security, ...ACTION_GROUPS.users, ...ACTION_GROUPS.system].sort());
  assert.deepEqual(actionsOf('security'), ACTION_GROUPS.security);
  assert.equal(actionsOf('nope'), null);
  assert.equal(actionsOf('constructor'), null);
});

test('failedAccount and maskAccount', () => {
  assert.equal(failedAccount('เข้าสู่ระบบไม่สำเร็จ (a@b.co)'), 'a@b.co');
  assert.equal(failedAccount('เข้าสู่ระบบไม่สำเร็จ'), null);
  assert.equal(failedAccount(null), null);
  assert.equal(maskAccount('somchai@gmail.com'), 'so•••@gmail.com');
  assert.equal(maskAccount('ab'), 'ab•••');
  assert.equal(maskAccount('a@x.io'), 'a•••@x.io');
  assert.equal(maskAccount(null), null);
  assert.equal(maskAccount(''), null);
});

const row = (id, account, ip, action = 'auth.failed') => ({
  id, at: `2026-12-13T00:00:${String(id).padStart(2, '0')}.000Z`, action, ip, actor_name: null,
  summary: account ? `เข้าสู่ระบบไม่สำเร็จ (${account})` : 'x',
});

test('five failures of one account collapse into one row', () => {
  const rows = [5, 4, 3, 2, 1].map((id) => row(id, 'somchai@gmail.com', `10.0.0.${id}`));
  const out = collapseFailed(rows);
  assert.equal(out.length, 1);
  assert.equal(out[0].count, 5);
  assert.equal(out[0].id, 5);
  assert.equal(out[0].at, rows[0].at);
  assert.equal(out[0].first_at, rows[4].at);
  assert.equal(out[0].summary, 'เข้าสู่ระบบไม่สำเร็จ 5 ครั้ง · บัญชี so•••@gmail.com');
  assert.equal(out[0].failed, true);
  assert.equal(out[0].label, 'เข้าสู่ระบบไม่สำเร็จ');
});

test('two accounts from one IP collapse', () => {
  const out = collapseFailed([row(2, 'a@x.io', '9.9.9.9'), row(1, 'b@x.io', '9.9.9.9')]);
  assert.equal(out.length, 1);
  assert.equal(out[0].summary, 'เข้าสู่ระบบไม่สำเร็จ 2 ครั้ง · 2 บัญชีจากที่เดียวกัน');
});

test('different account and IP do not collapse', () => {
  assert.equal(collapseFailed([row(2, 'a@x.io', '1.1.1.1'), row(1, 'b@x.io', '2.2.2.2')]).length, 2);
});

test('a row of another action in between splits the groups', () => {
  const rows = [row(4, 'a@x.io', '1'), row(3, 'a@x.io', '1'), row(2, null, null, 'role.change'), row(1, 'a@x.io', '1')];
  const out = collapseFailed(rows);
  assert.deepEqual(out.map((r) => r.count), [2, 1, 1]);
  assert.equal(out[1].failed, false);
  assert.equal(out[1].label, 'เปลี่ยนบทบาท');
});

test('a single failure keeps the short summary', () => {
  const out = collapseFailed([row(1, 'somchai@gmail.com', '1')]);
  assert.equal(out[0].summary, 'เข้าสู่ระบบไม่สำเร็จ · บัญชี so•••@gmail.com');
  assert.equal(out[0].count, 1);
});

test('no row ever carries ip or action', () => {
  const out = collapseFailed([row(3, 'a@x.io', '203.0.113.9'), row(2, 'a@x.io', '203.0.113.9'), row(1, null, null, 'settings.update')]);
  for (const r of out) {
    assert.ok(!('ip' in r) && !('action' in r));
    assert.ok(!JSON.stringify(r).includes('203.0.113.9'));
  }
});

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'node_modules' || name === 'certs') return [];
    return statSync(path).isDirectory() ? files(path) : name.endsWith('.js') ? [path] : [];
  });
}

test('every audit action written anywhere has a Thai label', () => {
  const root = new URL('..', import.meta.url).pathname;
  const found = new Set(['user.suspend', 'user.ban', 'lesson.publish', 'lesson.update']);
  for (const file of [...files(join(root, 'src')), ...files(join(root, 'scripts'))]) {
    for (const m of readFileSync(file, 'utf8').matchAll(/action: '([a-z_.]+)'/g)) found.add(m[1]);
  }
  for (const action of found) assert.ok(Object.hasOwn(ACTION_LABELS, action), `missing label for ${action}`);
});
