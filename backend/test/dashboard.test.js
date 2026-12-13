import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { dashboard, dashboardCsv } from '../src/admin/dashboard.js';
import { writeAudit } from '../src/db/audit.js';
import { openDb } from '../src/db/index.js';
import { TelemetryStore } from '../src/modules/telemetry/store.js';
import { addDays, bumpDailyVisit, thaiDay } from '../src/db/visits.js';
import { SimRunner } from '../src/sim/runner.js';
import { client, loggedIn, makeUser, startTestApp } from './helpers.js';

const DAY = 86400000;
const GET = '/api/v1/admin/dashboard';
let t;
let runner;
let owner;
let admin;
let member;
let a;

beforeEach(async () => {
  runner = new SimRunner({ wsPath: '/nonexistent' });
  t = await startTestApp({ runner });
  owner = await makeUser(t.db, 'owner', { role: 'admin', isOwner: true });
  admin = await makeUser(t.db, 'admin', { role: 'admin' });
  member = await makeUser(t.db, 'member');
  a = await loggedIn(t.base, admin);
});
afterEach(() => t.close());

const get = async (query = '') => (await a.get(`${GET}${query}`)).body;
const mission = (userId, startedAt, result = 'ok') => t.db.prepare(`INSERT INTO missions
  (user_id, world, robot_count, result, started_at, ended_at, duration_s) VALUES (?, 'maze', 1, ?, ?, ?, 1)`)
  .run(userId, result, startedAt, startedAt);
const audit = (action, extra = {}) => writeAudit(t.db, { action, summary: extra.summary ?? action, ...extra });
const ago = (ms) => new Date(Date.now() - ms).toISOString();

test('a database with no rows answers zeros, six health items, no removed fields', async () => {
  const empty = openDb();
  const d = await dashboard(empty, { range: '7d', store: new TelemetryStore(), runner: new SimRunner({ wsPath: '/nonexistent' }), backupDir: '/nonexistent/backups' });
  assert.deepEqual(Object.keys(d).sort(), ['funnel', 'health', 'kpi', 'per_day', 'period', 'range', 'recent', 'security', 'todo', 'tracking_since']);
  for (const k of ['sim', 'lessons', 'worlds', 'lesson_completion', 'members_total', 'online', 'results', 'failed_logins']) assert.ok(!(k in d), k);
  assert.deepEqual(d.kpi, {
    visitors: { current: { members: 0, trials: 0 }, previous: { members: 0, trials: 0 } },
    new_members: { current: { count: 0 }, previous: { count: 0 } },
    missions: { current: { count: 0, ok: 0 }, previous: { count: 0, ok: 0 } },
    trial_signups: { current: { count: 0 }, previous: { count: 0 } },
  });
  assert.equal(d.tracking_since, null);
  assert.equal(d.per_day.length, 7);
  assert.ok(d.per_day.every((row) => row.members === 0 && row.trials === 0 && Object.keys(row).length === 3));
  assert.equal(d.health.length, 6);
  assert.deepEqual(d.funnel, { sim_builds: 0, sim_starts: 0, saved: 0, goal_ok: 0 });
  assert.deepEqual(d.security, { failed_logins: { current: 0, previous: 0, last_24h: 0, threshold_24h: 20 }, role_changes: [] });
  assert.deepEqual(d.recent, []);
  assert.equal((await dashboard(empty, { range: 'all', store: new TelemetryStore(), runner: new SimRunner({ wsPath: '/nonexistent' }), backupDir: '/x' })).period.from, thaiDay());
});

test('dashboard answers 200 with the contract shape over HTTP', async () => {
  const res = await a.get(GET);
  assert.equal(res.status, 200);
  const d = res.body;
  assert.deepEqual(Object.keys(d).sort(), ['funnel', 'health', 'kpi', 'per_day', 'period', 'range', 'recent', 'security', 'todo', 'tracking_since']);
  assert.equal(d.range, '7d');
  const today = thaiDay();
  assert.deepEqual(d.period, { from: addDays(today, -6), to: today, previous_from: addDays(today, -13), previous_to: addDays(today, -7) });
  assert.equal(d.tracking_since, today); // the admin's own request is the first visit counted
  assert.deepEqual(d.kpi.visitors.current, { members: 1, trials: 0 });
  assert.deepEqual(d.kpi.new_members.current, { count: 3 });
  assert.equal(d.health.length, 6);
});

test('range=all has null previous everywhere and 30 chart days', async () => {
  const d = await get('?range=all');
  assert.equal(d.range, 'all');
  assert.equal(d.period.previous_from, null);
  assert.equal(d.period.previous_to, null);
  assert.equal(d.period.to, thaiDay());
  for (const key of ['visitors', 'new_members', 'missions', 'trial_signups']) assert.equal(d.kpi[key].previous, null, key);
  assert.equal(d.security.failed_logins.previous, null);
  assert.equal(d.per_day.length, 30);
});

test('range=30d has 30 chart days; bad ranges are 400', async () => {
  const d = await get('?range=30d');
  assert.equal(d.per_day.length, 30);
  assert.equal(d.period.from, addDays(thaiDay(), -29));
  const bad = await a.get(`${GET}?range=1y`);
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'VALIDATION');
  assert.equal(bad.body.error.message, 'ช่วงเวลาต้องเป็น 7d, 30d หรือ all');
  assert.equal((await a.get(`${GET}?range=constructor`)).status, 400);
});

test('dashboard needs dash.view: member 403, anonymous 401', async () => {
  assert.equal((await (await loggedIn(t.base, member)).get(GET)).status, 403);
  assert.equal((await client(t.base).get(GET)).status, 401);
});

test('suspended todo counts suspended only (bug ข)', async () => {
  assert.equal((await get()).todo.some((x) => x.kind === 'suspended'), false);
  const s = await makeUser(t.db, 's1');
  const b = await makeUser(t.db, 'b1');
  await t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(s.id);
  await t.db.prepare("UPDATE users SET status = 'banned' WHERE id = ?").run(b.id);
  assert.deepEqual((await get()).todo.find((x) => x.kind === 'suspended'),
    { kind: 'suspended', severity: 'warn', count: 1, text: '1 บัญชีถูกระงับอยู่', link: '/admin/users?status=suspended' });
});

test('failed login alert at 20 in 24h', async () => {
  for (let i = 0; i < 19; i += 1) await audit('auth.failed');
  let d = await get();
  assert.equal(d.todo.some((x) => x.kind === 'failed_logins'), false);
  assert.equal(d.security.failed_logins.last_24h, 19);
  await audit('auth.failed');
  d = await get();
  assert.deepEqual(d.todo.find((x) => x.kind === 'failed_logins'),
    { kind: 'failed_logins', severity: 'bad', count: 20, text: 'ล็อกอินล้มเหลว 20 ครั้งใน 24 ชม. (เกณฑ์ 20)', link: '/admin/audit' });
  // a row older than 24h is not counted in last_24h but still counts in the 7d range
  await t.db.prepare(`INSERT INTO audit_log (at, action, summary) VALUES (?, 'auth.failed', 'old')`).run(ago(25 * 3600000));
  d = await get();
  assert.equal(d.security.failed_logins.last_24h, 20);
  assert.equal(d.security.failed_logins.current, 21);
});

test('failed login todo ignores the selected range', async () => {
  for (let i = 0; i < 20; i += 1) await audit('auth.failed');
  assert.equal((await get('?range=30d')).todo.find((x) => x.kind === 'failed_logins').count, 20);
});

test('backup, disk and sim todos follow health', async () => {
  runner.error = { code: 'BUILD_FAILED', message: 'x' };
  const todo = (await get()).todo;
  assert.deepEqual(todo.find((x) => x.kind === 'backup'),
    { kind: 'backup', severity: 'warn', text: 'ยังไม่เคยสำรองข้อมูล', link: '/admin/backups' });
  assert.deepEqual(todo.find((x) => x.kind === 'sim_failed'),
    { kind: 'sim_failed', severity: 'warn', text: 'ซิมล้มล่าสุด: BUILD_FAILED', link: '/admin/system' });
  const disk = todo.find((x) => x.kind === 'disk'); // /nonexistent/backups cannot be read in the test app
  assert.equal(disk.text, 'ดิสก์ใกล้เต็ม: อ่านพื้นที่ดิสก์ไม่ได้');
  assert.equal(disk.link, '/admin/system');
  assert.deepEqual(todo.map((x) => x.kind).slice(0, 3), ['backup', 'disk', 'sim_failed']);
  const health = (await get()).health;
  assert.equal(health.find((h) => h.key === 'sim').status, 'warn');
});

test('owners, messages and maintenance todos', async () => {
  let todo = (await get()).todo;
  assert.deepEqual(todo.find((x) => x.kind === 'owners'),
    { kind: 'owners', severity: 'warn', text: 'มีเจ้าของระบบคนเดียว แนะนำให้มี 2 คน', link: '/admin/users?role=admin' });
  assert.equal(todo.some((x) => x.kind === 'messages' || x.kind === 'maintenance'), false);
  await t.db.prepare(`INSERT INTO contact_messages (name, email, topic, message, status, created_at)
    VALUES ('n', 'e@x.test', 't', 'm', 'new', ?)`).run(new Date().toISOString());
  await t.db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance', 'true') ON CONFLICT (key) DO UPDATE SET value = excluded.value").run();
  todo = (await get()).todo;
  assert.deepEqual(todo.find((x) => x.kind === 'messages'),
    { kind: 'messages', severity: 'warn', count: 1, text: 'ข้อความติดต่อใหม่ 1 ข้อความ', link: '/admin/messages' });
  assert.equal(todo.find((x) => x.kind === 'maintenance').text, 'เว็บอยู่ในโหมดปิดปรับปรุง');
  const order = todo.map((x) => x.kind);
  assert.deepEqual(order.filter((k) => ['messages', 'owners', 'maintenance'].includes(k)), ['messages', 'owners', 'maintenance']);
});

test('kpi compares with the previous period', async () => {
  await mission(member.id, ago(DAY), 'ok');
  await mission(member.id, ago(8 * DAY), 'stop');
  const today = thaiDay();
  await bumpDailyVisit(t.db, 'members', addDays(today, -8));
  await bumpDailyVisit(t.db, 'trials', today);
  await bumpDailyVisit(t.db, 'trial_signups', today);
  const d = await get();
  assert.deepEqual(d.kpi.missions, { current: { count: 1, ok: 1 }, previous: { count: 1, ok: 0 } });
  assert.deepEqual(d.kpi.visitors.previous, { members: 1, trials: 0 });
  assert.deepEqual(d.kpi.visitors.current, { members: 1, trials: 1 }); // members: the admin's own request
  assert.deepEqual(d.kpi.trial_signups.current, { count: 1 });
  assert.deepEqual(d.funnel, { sim_builds: 0, sim_starts: 0, saved: 1, goal_ok: 1 });
  assert.equal(d.tracking_since, addDays(today, -8));
  assert.deepEqual(d.per_day.at(-1), { day: today, members: 1, trials: 1 });
  const all = await get('?range=all');
  assert.deepEqual(all.kpi.missions.current, { count: 2, ok: 1 });
});

test('deleted missions are not counted', async () => {
  await mission(member.id, ago(DAY));
  await t.db.prepare('UPDATE missions SET deleted_at = ?').run(new Date().toISOString());
  assert.deepEqual((await get()).kpi.missions.current, { count: 0, ok: 0 });
});

test('funnel counts sim builds and starts in the range', async () => {
  await audit('sim.build');
  await audit('sim.start');
  await audit('sim.start');
  assert.deepEqual((await get()).funnel, { sim_builds: 1, sim_starts: 2, saved: 0, goal_ok: 0 });
});

test('recent shows Thai labels and hides raw actions', async () => {
  await audit('user.suspend', { actorId: admin.id, summary: 'ระงับ นก · สแปม' });
  await audit('auth.failed', { summary: 'ล็อกอินล้มเหลว: someone@x.test' });
  await audit('sim.start');
  const { recent } = await get();
  assert.equal(recent.length, 1);
  assert.equal(recent[0].label, 'ระงับบัญชี');
  assert.equal(recent[0].summary, 'ระงับ นก · สแปม');
  assert.equal(recent[0].actor_name, 'admin');
  assert.ok(!('action' in recent[0]));
  assert.deepEqual(Object.keys(recent[0]).sort(), ['actor_name', 'at', 'id', 'label', 'summary']);
  await audit('settings.update');
  assert.equal((await get()).recent[0].actor_name, null);
});

test('recent keeps only the latest eight', async () => {
  for (let i = 0; i < 10; i += 1) await audit('settings.update', { summary: `s${i}` });
  const { recent } = await get();
  assert.equal(recent.length, 8);
  assert.equal(recent[0].summary, 's9');
});

test('role changes show from/to roles', async () => {
  const o = await loggedIn(t.base, owner);
  const res = await o.post(`/api/v1/admin/users/${member.id}/role`, { role: 'admin', is_owner: false });
  assert.equal(res.status, 200);
  const { security, recent } = await get();
  assert.equal(security.role_changes.length, 1);
  assert.deepEqual({ ...security.role_changes[0], id: 0, at: '' },
    { id: 0, at: '', actor_name: 'owner', target_name: 'member', from_role: 'member', to_role: 'admin' });
  assert.equal(recent[0].label, 'เปลี่ยนบทบาท');
});

test('role changes with unreadable JSON give null roles; only five rows', async () => {
  await t.db.prepare(`INSERT INTO audit_log (at, action, target_type, target_id, summary, before, after)
    VALUES (?, 'role.change', 'user', 'gone', 'x', 'not json', '{"role":"member","is_owner":0}')`).run(new Date().toISOString());
  let rows = (await get()).security.role_changes;
  assert.equal(rows[0].from_role, null);
  assert.equal(rows[0].to_role, 'member');
  assert.equal(rows[0].target_name, null);
  for (let i = 0; i < 6; i += 1) await audit('role.change', { targetId: member.id });
  rows = (await get()).security.role_changes;
  assert.equal(rows.length, 5);
});

// ===== CSV =====
const CSV = `${GET}/export.csv`;
const csvOf = async (query = '') => {
  // fetch the raw bytes: text decoding would strip the BOM
  const res = await fetch(`${t.base}${CSV}${query}`, { headers: { Cookie: a.cookie() } });
  assert.equal(res.status, 200);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const body = bytes.subarray(3).toString('utf8');
  return { res, body, lines: body.split('\r\n') };
};

test('dashboard CSV has BOM, CRLF, headers and seven daily rows', async () => {
  const { res, body, lines } = await csvOf();
  assert.match(res.headers.get('content-type'), /text\/csv; charset=utf-8/);
  assert.match(res.headers.get('content-disposition'), /^attachment; filename="dashboard-7d-\d{4}-\d{2}-\d{2}\.csv"$/);
  const today = thaiDay();
  assert.ok(res.headers.get('content-disposition').includes(`dashboard-7d-${today}.csv`));
  assert.equal(lines[0], `ช่วงเวลา,${addDays(today, -6)} ถึง ${today} (เวลาไทย)`);
  assert.equal(lines[1], `เทียบกับ,${addDays(today, -13)} ถึง ${addDays(today, -7)}`);
  assert.equal(lines[2], '');
  assert.equal(lines[3], 'ตัวชี้วัด,ช่วงนี้,ช่วงก่อน');
  assert.deepEqual(lines.slice(4, 11).map((l) => l.split(',')[0]), ['สมาชิกที่เข้าใช้ (รวมรายวัน)', 'guest ที่เริ่มใช้', 'สมาชิกใหม่',
    'ภารกิจที่บันทึก', 'ภารกิจที่ถึงเป้าหมายครบ', 'guest ที่สมัครระหว่างใช้', 'ล็อกอินล้มเหลว']);
  assert.equal(lines[11], '');
  assert.equal(lines[12], 'วันที่,สมาชิกที่เข้าใช้,guest ที่เริ่มใช้,guest ที่สมัคร,สมาชิกใหม่,ภารกิจที่บันทึก,ภารกิจที่ถึงเป้าหมายครบ');
  assert.deepEqual(lines.slice(13, 20).map((l) => l.split(',')[0]), Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)));
  assert.equal(lines.length, 21);
  assert.equal(lines[20], '');
  assert.ok(!/(?<!\r)\n/.test(body)); // every line break is CRLF
});

test('dashboard CSV values match the dashboard numbers', async () => {
  const today = thaiDay();
  await bumpDailyVisit(t.db, 'trials', today);
  await bumpDailyVisit(t.db, 'trials', today);
  await bumpDailyVisit(t.db, 'trial_signups', today);
  await mission(member.id, new Date().toISOString(), 'ok');
  await mission(member.id, new Date().toISOString(), 'stop');
  await audit('auth.failed');
  const { lines } = await csvOf();
  assert.equal(lines[4], 'สมาชิกที่เข้าใช้ (รวมรายวัน),1,0');
  assert.equal(lines[5], 'guest ที่เริ่มใช้,2,0');
  assert.equal(lines[6], 'สมาชิกใหม่,3,0');
  assert.equal(lines[7], 'ภารกิจที่บันทึก,2,0');
  assert.equal(lines[8], 'ภารกิจที่ถึงเป้าหมายครบ,1,0');
  assert.equal(lines[9], 'guest ที่สมัครระหว่างใช้,1,0');
  assert.equal(lines[10], 'ล็อกอินล้มเหลว,1,0');
  assert.equal(lines[19], `${today},1,2,1,3,2,1`);
  assert.equal(lines[13], `${addDays(today, -6)},0,0,0,0,0,0`);
});

test('dashboard CSV for all has no previous column values', async () => {
  const { lines } = await csvOf('?range=all');
  assert.equal(lines[0], `ช่วงเวลา,ทั้งหมด ถึง ${thaiDay()} (เวลาไทย)`);
  assert.equal(lines[1], 'เทียบกับ,ไม่มี');
  assert.equal(lines[4], 'สมาชิกที่เข้าใช้ (รวมรายวัน),1,');
  assert.ok(lines.slice(4, 11).every((l) => l.endsWith(',')));
  assert.equal(lines.length, 15); // all starts at the first sign-up day: one daily row
});

test('dashboard CSV rejects bad ranges and needs dash.view', async () => {
  assert.equal((await a.get(`${CSV}?range=1y`)).status, 400);
  assert.equal((await (await loggedIn(t.base, member)).get(CSV)).status, 403);
  assert.equal((await client(t.base).get(CSV)).status, 401);
});

test('CSV daily rows split at Thai midnight (17:00Z)', async () => {
  await mission(member.id, '2026-12-12T16:59:59.999Z', 'ok');
  await mission(member.id, '2026-12-12T17:00:00.000Z', 'ok');
  const { body } = await dashboardCsv(t.db, { range: '7d', now: Date.parse('2026-12-13T05:00:00.000Z') });
  const rows = Object.fromEntries(body.split('\r\n').filter((l) => /^2026-12-\d\d,/.test(l)).map((l) => [l.slice(0, 10), l.split(',')]));
  assert.equal(rows['2026-12-12'][5], '1');
  assert.equal(rows['2026-12-13'][5], '1');
  assert.equal(Object.keys(rows).length, 7);
  assert.ok(body.startsWith('ช่วงเวลา,2026-12-07 ถึง 2026-12-13'));
  assert.ok(!body.startsWith('\uFEFF'));
});

test('audit CSV escapes formula names', async () => {
  const tricky = await makeUser(t.db, '=HYPERLINK("x")');
  await audit('settings.update', { actorId: tricky.id, summary: '=cmd|calc' });
  const res = await a.get('/api/v1/admin/audit/export.csv');
  assert.equal(res.status, 200);
  assert.ok(res.body.includes(`"'=HYPERLINK(""x"")"`), res.body);
  assert.ok(res.body.includes("'=cmd|calc"));
});
