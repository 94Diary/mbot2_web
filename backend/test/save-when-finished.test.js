import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { MissionRecorder } from '../src/missions/recorder.js';
import { SimResetClient } from '../src/sim/reset.js';
import { SimRunner } from '../src/sim/runner.js';
import { client, loggedIn as login, makeUser, startTestApp } from './helpers.js';

function fakeRunner() {
  const spawn = () => {
    const child = new EventEmitter();
    child.pid = 4243;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    spawn.child = child;
    return child;
  };
  const kill = (_pid, signal) => { if (signal === 'SIGINT') setImmediate(() => spawn.child.emit('exit', 0)); };
  return new SimRunner({ wsPath: '/ws', spawn, kill });
}

function fakeReset() {
  const ctl = { client: new SimResetClient(), calls: 0, pending: [] };
  ctl.client.attach({ available: () => true, call: () => new Promise((resolve) => { ctl.calls += 1; ctl.pending.push(resolve); }) });
  return ctl;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sessions = new Map();
async function loggedIn(base, user) {
  if (!sessions.has(user.id)) sessions.set(user.id, await login(base, user));
  return sessions.get(user.id);
}

const T0 = Date.parse('2026-12-13T08:00:00.000Z');
const START = { count: 1, world: 'Map1', build: false, headless: true };
const clock = { t: T0 };
let t;
let reset;
let ann;
let bob;

before(async () => {
  reset = fakeReset();
  t = await startTestApp({
    runner: fakeRunner(), simReset: reset.client, resetTimeouts: { callMs: 300, linkMs: 300 }, listWorlds: () => ['Map1'],
    recorder: new MissionRecorder({ now: () => clock.t }),
  });
  ann = await makeUser(t.db, 'ann');
  bob = await makeUser(t.db, 'bob');
});
after(() => t.close());

const team = (runId, state = 'SEARCH') => t.app.store.ingest('/maze_team/state', JSON.stringify({
  run_id: runId, junctions: [], robots: { mbot1: { x: 0, y: 0, state } },
}));
const simState = async (c) => (await c.get('/api/v1/sim/state')).body;
const mission = async (c) => (await c.get('/api/v1/mission/current')).body;
const auditRows = (action) => t.db.prepare('SELECT * FROM audit_log WHERE action = ?').all(action);

async function goRunning(c, runId = 'r1') {
  clock.t = T0;
  assert.equal((await c.post('/api/v1/sim/start', START)).status, 202);
  team(runId);
  assert.equal((await simState(c)).state, 'running');
}
async function reachGoal(runId = 'r1') {
  clock.t = T0 + 85_000;
  team(runId, 'GOAL_REACHED');
  clock.t = T0 + 200_000;
}
async function cleanup(c) {
  await c.post('/api/v1/sim/stop?wait=1');
  await c.post('/api/v1/mission/discard');
}

test('save before finish is refused', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  assert.equal((await c.post('/api/v1/mission/save', {})).body.error.code, 'NOT_ENDED');
  const discard = await c.post('/api/v1/mission/discard');
  assert.equal(discard.status, 409);
  assert.equal(discard.body.error.code, 'RUNNING');
  assert.equal((await mission(c)).phase, 'recording');
  await cleanup(c);
});

test('save and discard still need a session', async () => {
  assert.equal((await client(t.base).post('/api/v1/mission/save', {})).status, 401);
  assert.equal((await client(t.base).post('/api/v1/mission/discard')).status, 401);
});

test('save when finished keeps the sim running', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  await reachGoal();
  assert.ok((await mission(c)).finished_at);
  const res = await c.post('/api/v1/mission/save', {});
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const saved = (await c.get(`/api/v1/missions/${res.body.id}`)).body;
  assert.equal(saved.env.end_reason, 'finished');
  assert.equal(saved.duration_s, 85);
  assert.equal(saved.robots[0].goal_elapsed_s, 85);
  assert.equal((await simState(c)).state, 'running');
  assert.equal((await mission(c)).phase, 'idle');
  assert.equal(auditRows('mission.save').length, 1);
  await cleanup(c);
});

test('discard when finished stores nothing and keeps the sim running', async () => {
  const c = await loggedIn(t.base, ann);
  const before = (await c.get('/api/v1/missions')).body.total;
  await goRunning(c);
  await reachGoal();
  assert.equal((await c.post('/api/v1/mission/discard')).status, 204);
  assert.equal((await c.get('/api/v1/missions')).body.total, before);
  assert.equal((await simState(c)).state, 'running');
  assert.equal((await mission(c)).phase, 'idle');
  await cleanup(c);
});

test('a refused save leaves the round open', async () => {
  const c = await loggedIn(t.base, ann);
  const other = await loggedIn(t.base, bob);
  await goRunning(c);
  await reachGoal();
  const tooLong = await c.post('/api/v1/mission/save', { map_name: 'a'.repeat(61) });
  assert.equal(tooLong.status, 400);
  assert.equal((await mission(c)).phase, 'recording');
  const foreign = await other.post('/api/v1/mission/save', {});
  assert.equal(foreign.status, 403);
  assert.equal((await mission(c)).phase, 'recording');
  assert.equal((await simState(c)).state, 'running');
  await cleanup(c);
});

test('reset after saving starts attempt 2; saving again at reset has nothing to save', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  await reachGoal();
  assert.equal((await c.post('/api/v1/mission/save', {})).status, 201);
  const nothing = await c.post('/api/v1/sim/reset', { save: true });
  assert.equal(nothing.status, 409);
  assert.equal(nothing.body.error.code, 'NOTHING_TO_SAVE');
  const res = await c.post('/api/v1/sim/reset', { save: false });
  assert.equal(res.status, 202, JSON.stringify(res.body));
  reset.pending.at(-1)({ success: true, message: '' });
  await sleep(20);
  team('r2');
  const after = await simState(c);
  assert.equal(after.state, 'running');
  assert.equal(after.attempt, 2);
  assert.equal((await mission(c)).phase, 'recording');
  assert.equal((await mission(c)).finished_at, null);
  await cleanup(c);
});

test('stop after saving adds no mission', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  await reachGoal();
  assert.equal((await c.post('/api/v1/mission/save', {})).status, 201);
  const total = (await c.get('/api/v1/missions')).body.total;
  assert.equal((await c.post('/api/v1/sim/stop?wait=1')).status, 202);
  assert.equal((await c.get('/api/v1/missions')).body.total, total);
  assert.equal((await mission(c)).phase, 'idle');
  await cleanup(c);
});

test('discard is only for the round starter or data.view', async () => {
  const c = await loggedIn(t.base, ann);
  const other = await loggedIn(t.base, bob);
  const admin = await loggedIn(t.base, await makeUser(t.db, 'root', { role: 'admin' }));
  await goRunning(c);
  await reachGoal();
  const refused = await other.post('/api/v1/mission/discard');
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'FORBIDDEN');
  assert.equal(refused.body.error.message, 'ทิ้งผลได้เฉพาะคนที่เริ่มภารกิจนี้');
  assert.equal((await mission(c)).phase, 'recording');
  assert.equal((await admin.post('/api/v1/mission/discard')).status, 204);
  assert.equal((await mission(c)).phase, 'idle');
  await cleanup(c);
  await goRunning(c);
  await reachGoal();
  assert.equal((await c.post('/api/v1/mission/discard')).status, 204);
  assert.equal((await other.post('/api/v1/mission/discard')).status, 204, 'idle keeps the old behaviour');
  await cleanup(c);
});
