import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { writeAudit } from '../src/db/audit.js';
import { ORIGIN, client, loggedIn, makeUser, startTestApp } from './helpers.js';

const DAY = 86400000;
const URL = '/api/v1/admin/sim-usage';
const ago = (ms) => new Date(Date.now() - ms).toISOString();
let t;
let a;
let people;

const audit = (action, actorId, at) => (at
  ? t.db.prepare('INSERT INTO audit_log (at, actor_id, action, summary) VALUES (?, ?, ?, ?)').run(at, actorId, action, action)
  : writeAudit(t.db, { action, actorId, summary: action }));
const mission = (userId, at, result = 'ok') => t.db.prepare(`INSERT INTO missions
  (user_id, world, robot_count, result, started_at, ended_at, duration_s) VALUES (?, 'maze', 1, ?, ?, ?, 1)`).run(userId, result, at, at);

beforeEach(async () => {
  t = await startTestApp();
  const admin = await makeUser(t.db, 'admin', { role: 'admin' });
  a = await loggedIn(t.base, admin);
  people = { nok: await makeUser(t.db, 'Nok'), bee: await makeUser(t.db, 'bee'), cat: await makeUser(t.db, 'cat') };
  // nok: 2 builds, 3 starts, 2 missions (1 ok); bee: 1 start only; cat: 1 mission not ok
  for (let i = 0; i < 2; i += 1) await audit('sim.build', people.nok.id);
  for (let i = 0; i < 3; i += 1) await audit('sim.start', people.nok.id, ago(i * 1000 + 10));
  await mission(people.nok.id, ago(DAY), 'ok');
  await mission(people.nok.id, ago(2 * DAY), 'stop');
  await audit('sim.start', people.bee.id, ago(5 * 60000));
  await mission(people.cat.id, ago(3 * DAY), 'part');
  await audit('sim.start', null); // no person
  await mission(people.nok.id, ago(40 * DAY), 'ok'); // outside 7d
});
afterEach(() => t.close());

const get = (query = '') => a.get(`${URL}${query}`);

test('steps equal the dashboard steps for the same range', async () => {
  for (const range of ['7d', '30d', 'all']) {
    const sim = (await get(`?range=${range}`)).body;
    const dash = (await a.get(`/api/v1/admin/dashboard?range=${range}`)).body;
    assert.deepEqual(sim.steps, dash.sim_usage.steps, range);
    assert.deepEqual(sim.period, dash.period);
  }
  const sim = (await get()).body;
  assert.deepEqual(sim.steps, [
    { key: 'build', people: 1, count: 2 }, { key: 'start', people: 2, count: 4 },
    { key: 'save', people: 2, count: 3 }, { key: 'goal', people: 1, count: 1 }]);
});

test('one row per person with counts, newest activity first', async () => {
  const body = (await get()).body;
  assert.equal(body.range, '7d');
  assert.equal(body.total, 3);
  assert.deepEqual([body.page, body.page_size], [1, 20]);
  assert.deepEqual(body.items.map((i) => i.display_name), ['Nok', 'bee', 'cat']);
  const nok = body.items[0];
  assert.deepEqual([nok.builds, nok.starts, nok.saves, nok.goals], [2, 3, 2, 1]);
  assert.equal(nok.user_id, people.nok.id);
  assert.deepEqual(Object.keys(nok).sort(), ['avatar_color', 'builds', 'display_name', 'goals', 'last_at', 'saves', 'starts', 'user_id']);
  assert.ok(Date.parse(nok.last_at) >= Date.parse(body.items[1].last_at));
  assert.ok(!JSON.stringify(body).includes('@test.local'));
});

test('filters started_no_save and saved_no_goal', async () => {
  assert.deepEqual((await get('?filter=started_no_save')).body.items.map((i) => i.display_name), ['bee']);
  assert.deepEqual((await get('?filter=saved_no_goal')).body.items.map((i) => i.display_name), ['cat']);
  assert.equal((await get('?filter=started_no_save')).body.total, 1);
  assert.equal((await get('?filter=')).body.total, 3);
  const bad = await get('?filter=x');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'VALIDATION');
});

test('search by name ignores case; long q is cut at 80 and does not fail', async () => {
  assert.deepEqual((await get(`?q=${encodeURIComponent('nO')}`)).body.items.map((i) => i.display_name), ['Nok']);
  assert.equal((await get('?q=zzz')).body.total, 0);
  const long = await get(`?q=${'a'.repeat(200)}`);
  assert.equal(long.status, 200);
  assert.equal(long.body.total, 0);
  assert.equal((await get('?q=%25')).body.total, 0); // not a LIKE wildcard
});

test('deleted users lose their name and colour', async () => {
  await t.db.prepare("UPDATE users SET status = 'deleted' WHERE id = ?").run(people.cat.id);
  const cat = (await get()).body.items.find((i) => i.user_id === people.cat.id);
  assert.equal(cat.display_name, null);
  assert.equal(cat.avatar_color, null);
  assert.equal(cat.saves, 1);
});

test('range all counts older missions; bad range is 400', async () => {
  assert.equal((await get('?range=all')).body.items.find((i) => i.user_id === people.nok.id).saves, 3);
  const bad = await get('?range=1y');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.message, 'ช่วงเวลาต้องเป็น 7d, 30d หรือ all');
});

test('pagination', async () => {
  const body = (await get('?page_size=10&page=2')).body;
  assert.deepEqual([body.items.length, body.total, body.page, body.page_size], [0, 3, 2, 10]);
  const first = (await get('?page_size=10')).body;
  assert.equal(first.items.length, 3);
  assert.equal((await get('?page_size=15')).status, 400);
  assert.equal((await get('?page=0')).status, 400);
});

test('needs data.view: member 403, guest TRIAL_NOT_ALLOWED, anonymous 401', async () => {
  assert.equal((await (await loggedIn(t.base, people.cat)).get(URL)).status, 403);
  assert.equal((await client(t.base).get(URL)).status, 401);
  const { token } = t.app.trials.create();
  const guest = await fetch(t.base + URL, { headers: { Origin: ORIGIN, Cookie: `trial=${token}` } });
  assert.equal(guest.status, 403);
  assert.equal((await guest.json()).error.code, 'TRIAL_NOT_ALLOWED');
  assert.equal((await get()).status, 200);
});
