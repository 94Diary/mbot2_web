import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { healthItems } from '../src/system/health.js';
import { loggedIn, makeUser, startTestApp } from './helpers.js';

const H = 3600000;
const GB = 1024 ** 3;
const NOW = Date.parse('2026-12-13T12:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();
const base = () => ({
  server: { ok: true, uptime_s: 259200, node: 'v22.12.0', pid: 1 },
  database: { ok: true, size_bytes: 12 * 1024 ** 2 },
  disk: { free_bytes: 40 * GB, total_bytes: 250 * GB },
  ros: { ros_node_running: true, team_state_fresh: true, ros_error: null },
  sim: { state: 'idle', world: null, error: null },
  backup: { at: iso(NOW - 5 * H), ok: true, kind: 'auto' },
});
const item = (snapshot, key, options = {}) => healthItems(snapshot, { now: NOW, ...options }).find((i) => i.key === key);

test('health lists six items in fixed order', () => {
  const items = healthItems(base(), { now: NOW });
  assert.deepEqual(items.map((i) => i.key), ['server', 'database', 'backup', 'disk', 'ros', 'sim']);
  assert.deepEqual(items.map((i) => i.label), ['เซิร์ฟเวอร์', 'ฐานข้อมูล', 'สำรองข้อมูล', 'ดิสก์', 'ROS', 'ซิม']);
  assert.equal(item(base(), 'server').text, 'ทำงาน 3 วัน · Node v22.12.0');
  assert.equal(item(base(), 'server').status, 'ok');
});

test('backup age 25h ok, 26h warn, missing warn, failed bad', () => {
  const at = (hours, extra = {}) => ({ ...base(), backup: { at: iso(NOW - hours * H), ok: true, kind: 'auto', ...extra } });
  assert.deepEqual([item(base(), 'backup').status, item(base(), 'backup').text], ['ok', 'ล่าสุด 5 ชม. ที่แล้ว · สำเร็จ']);
  assert.equal(item(at(25), 'backup').status, 'ok');
  assert.deepEqual([item(at(26), 'backup').status, item(at(26), 'backup').text], ['warn', 'ล่าสุด 26 ชม. ที่แล้ว (เกิน 26 ชม.)']);
  assert.equal(item(at(30), 'backup').text, 'ล่าสุด 30 ชม. ที่แล้ว (เกิน 26 ชม.)');
  const none = item({ ...base(), backup: null }, 'backup');
  assert.deepEqual([none.status, none.text], ['warn', 'ยังไม่เคยสำรองข้อมูล']);
  const failed = item(at(1, { ok: false }), 'backup');
  assert.deepEqual([failed.status, failed.text], ['bad', 'รอบล่าสุดล้มเหลว']);
});

test('disk 16% ok, 15% warn, 5% bad, null warn', () => {
  const free = (ratio) => ({ ...base(), disk: { free_bytes: ratio * 100 * GB, total_bytes: 100 * GB } });
  assert.equal(item(free(0.16), 'disk').status, 'ok');
  assert.equal(item(free(0.15), 'disk').status, 'warn');
  assert.equal(item(free(0.05), 'disk').status, 'bad');
  assert.equal(item({ ...base(), disk: { free_bytes: 40 * GB, total_bytes: 250 * GB } }, 'disk').text, 'ว่าง 40 GB จาก 250 GB (16%)');
  assert.equal(item(free(0.09), 'disk').text, 'ว่างเหลือ 9% (9.0 GB)');
  assert.equal(item(free(0.03), 'disk').text, 'ว่างเหลือ 3% (3.0 GB)');
  const unknown = item({ ...base(), disk: null }, 'disk');
  assert.deepEqual([unknown.status, unknown.text], ['warn', 'อ่านพื้นที่ดิสก์ไม่ได้']);
});

test('ros down is bad', () => {
  const down = (ros_error) => ({ ...base(), ros: { ros_node_running: false, team_state_fresh: false, ros_error } });
  assert.deepEqual([item(down(null), 'ros').status, item(down(null), 'ros').text], ['bad', 'ยังไม่เชื่อม']);
  assert.equal(item(down('rclnodejs missing'), 'ros').text, 'ยังไม่เชื่อม: rclnodejs missing');
  assert.equal(item(down('x'.repeat(300)), 'ros').text, `ยังไม่เชื่อม: ${'x'.repeat(120)}`);
  assert.equal(item(base(), 'ros').text, 'เชื่อมแล้ว · ได้ข้อมูลทีมสด');
  const stale = { ...base(), ros: { ros_node_running: true, team_state_fresh: false, ros_error: null } };
  assert.equal(item(stale, 'ros').text, 'เชื่อมแล้ว · ยังไม่มีข้อมูลทีม');
});

test('sim error is warn with code', () => {
  const failed = { ...base(), sim: { state: 'idle', world: null, error: { code: 'BUILD_FAILED' } } };
  assert.deepEqual([item(failed, 'sim').status, item(failed, 'sim').text], ['warn', 'ล้มล่าสุด: BUILD_FAILED']);
  assert.deepEqual([item(base(), 'sim').status, item(base(), 'sim').text], ['ok', 'ไม่มีซิมรันอยู่']);
  const running = { ...base(), sim: { state: 'running', world: 'Map1_Walled', error: null } };
  assert.equal(item(running, 'sim').text, 'ซิมกำลังวิ่ง · Map1_Walled');
});

test('database text names the engine', () => {
  assert.equal(item(base(), 'database', { dbKind: 'postgres' }).text, 'Postgres · 12 MB');
  assert.equal(item(base(), 'database').text, 'SQLite · 12 MB');
  const bad = item({ ...base(), database: { ok: false, size_bytes: null } }, 'database');
  assert.deepEqual([bad.status, bad.text], ['bad', 'ตรวจฐานข้อมูลไม่ผ่าน']);
});

let t;
let admin;
let member;
before(async () => {
  t = await startTestApp();
  admin = await makeUser(t.db, 'admin', { role: 'admin' });
  member = await makeUser(t.db, 'member');
});
after(() => t.close());

test('GET /admin/system keeps old fields and adds health', async () => {
  const a = await loggedIn(t.base, admin);
  const sys = (await a.get('/api/v1/admin/system')).body;
  for (const key of ['server', 'database', 'disk', 'ros', 'sim', 'backup', 'missions_24h', 'messages_new', 'health']) assert.ok(key in sys, key);
  assert.equal(sys.health.length, 6);
  assert.equal(sys.health[1].text.startsWith('SQLite · '), true);
  assert.equal((await (await loggedIn(t.base, member)).get('/api/v1/admin/system')).status, 403);
});
