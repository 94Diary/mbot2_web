import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { writeAudit } from '../src/db/audit.js';
import { loggedIn, makeUser, startTestApp } from './helpers.js';

let t;
let a;
before(async () => {
  t = await startTestApp();
  const admin = await makeUser(t.db, 'admin', { role: 'admin' });
  a = await loggedIn(t.base, admin);
  for (const action of ['auth.failed', 'role.change', 'user.suspend', 'settings.update', 'sim.start', 'user.profile', 'weird.thing']) {
    await writeAudit(t.db, { actorId: admin.id, action, summary: `=${action}`, ip: '10.1.2.3' });
  }
});
after(() => t.close());

const list = async (query) => (await a.get(`/api/v1/admin/audit?${query}`));

test('group filters to the actions of that group', async () => {
  const security = (await list('group=security')).body;
  assert.deepEqual(security.items.map((i) => i.action).sort(), ['auth.failed', 'role.change']);
  assert.deepEqual((await list('group=users')).body.items.map((i) => i.action), ['user.suspend']);
  assert.deepEqual((await list('group=system')).body.items.map((i) => i.action), ['settings.update']);
  assert.equal((await list('group=important')).body.total, 4);
});

test('group combines with action', async () => {
  assert.equal((await list('group=security&action=auth.failed')).body.total, 1);
  assert.equal((await list('group=security&action=user.suspend')).body.total, 0);
});

test('bad group is 400', async () => {
  for (const g of ['x', 'constructor', 'security&group=users']) {
    const res = await list(`group=${g}`);
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION');
    assert.equal(res.body.error.message, 'กลุ่มไม่ถูกต้อง');
  }
  assert.equal((await list('group=users&group=system')).status, 400);
});

test('items carry label and group', async () => {
  const all = (await list('page_size=50')).body.items;
  const by = Object.fromEntries(all.map((i) => [i.action, i]));
  assert.deepEqual([by['auth.failed'].label, by['auth.failed'].group], ['เข้าสู่ระบบไม่สำเร็จ', 'security']);
  assert.deepEqual([by['sim.start'].label, by['sim.start'].group], ['เปิดซิม', null]);
  assert.deepEqual([by['weird.thing'].label, by['weird.thing'].group], ['อื่น ๆ', null]);
});

test('audit CSV: new header, label column, CRLF, formulas neutralised, group filter', async () => {
  const res = await fetch(`${t.base}/api/v1/admin/audit/export.csv?group=security`, { headers: { Cookie: a.cookie() } });
  assert.equal(res.status, 200);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const body = bytes.subarray(3).toString('utf8');
  assert.ok(!/(?<!\r)\n/.test(body));
  const lines = body.split('\r\n');
  assert.equal(lines[0], 'id,at,actor,action,label,target_type,target_id,summary,ip');
  assert.equal(lines.at(-1), '');
  assert.equal(lines.length, 2 + 2);
  assert.ok(lines.some((l) => l.includes(",auth.failed,เข้าสู่ระบบไม่สำเร็จ,")));
  assert.ok(body.includes("'=auth.failed"));
});
