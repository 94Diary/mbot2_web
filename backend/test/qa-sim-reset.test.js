// QA (Task Q1): races, audit content and edge cases of POST /sim/reset not covered by sim-reset-api.test.js.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { SimResetClient } from '../src/sim/reset.js';
import { SimRunner } from '../src/sim/runner.js';
import { loggedIn as login, makeUser, startTestApp } from './helpers.js';

function fakeRunner() {
  const spawn = () => {
    const child = new EventEmitter();
    child.pid = 4343;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    spawn.child = child;
    return child;
  };
  const kill = (_pid, signal) => { if (signal === 'SIGINT') setImmediate(() => spawn.child.emit('exit', 0)); };
  return new SimRunner({ wsPath: '/ws', spawn, kill });
}

function fakeReset() {
  const ctl = { client: new SimResetClient(), calls: [], pending: [], available: true, throwSync: false };
  ctl.client.attach({
    available: () => ctl.available,
    call: (ms) => {
      if (ctl.throwSync) throw new TypeError('sendRequestAsync is not a function');
      return new Promise((resolve, reject) => { ctl.calls.push(ms); ctl.pending.push({ resolve, reject }); });
    },
  });
  ctl.answer = (value, index = ctl.pending.length - 1) => ctl.pending[index].resolve(value);
  return ctl;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const LINK_MS = 60;
const START = { count: 2, world: 'Map1', build: false, headless: true };
let t;
let reset;
let ann;
let c;

before(async () => {
  reset = fakeReset();
  t = await startTestApp({
    runner: fakeRunner(), simReset: reset.client, resetTimeouts: { callMs: 50, linkMs: LINK_MS }, listWorlds: () => ['Map1'],
  });
  ann = await makeUser(t.db, 'qa_ann');
  c = await login(t.base, ann);
});
after(() => t.close());

const team = (runId) => t.app.store.ingest('/maze_team/state', JSON.stringify({
  run_id: runId, junctions: [], robots: { mbot1: { x: 0, y: 0, state: 'SEARCH' } },
}));
const simState = async () => (await c.get('/api/v1/sim/state')).body;
const auditRows = (action) => t.db.prepare('SELECT * FROM audit_log WHERE action = ? ORDER BY id').all(action);

async function goRunning(runId = 'r1') {
  const started = await c.post('/api/v1/sim/start', START);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  team(runId);
  assert.equal((await simState()).state, 'running');
}

async function cleanup() {
  await c.post('/api/v1/sim/stop?wait=1');
  await c.post('/api/v1/mission/discard');
  reset.calls.length = 0;
  reset.pending.length = 0;
  reset.available = true;
  reset.throwSync = false;
}

test('two resets at the same time: one 202, one 409 BUSY, one ROS call', async () => {
  await goRunning();
  const results = await Promise.all([
    c.post('/api/v1/sim/reset', { save: false }),
    c.post('/api/v1/sim/reset', { save: false }),
  ]);
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [202, 409]);
  assert.equal(results.find((r) => r.status === 409).body.error.code, 'BUSY');
  await sleep(10);
  assert.equal(reset.calls.length, 1);
  await cleanup();
});

test('two starts at the same time (service.start is async now): one 202, one 409 BUSY', async () => {
  const results = await Promise.all([
    c.post('/api/v1/sim/start', START),
    c.post('/api/v1/sim/start', START),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [202, 409]);
  assert.equal(results.find((r) => r.status === 409).body.error.code, 'BUSY');
  await cleanup();
});

test('stop while waiting for the new run: link timer is dropped, no late RESET_FAILED, store filter lifted', async () => {
  await goRunning();
  assert.equal((await c.post('/api/v1/sim/reset', { save: false })).status, 202);
  reset.answer({ success: true, message: 'ok' });
  await sleep(5); // timer for the new run is now armed
  assert.equal((await c.post('/api/v1/sim/stop?wait=1')).status, 202);
  await sleep(LINK_MS + 30);
  const state = await simState();
  assert.equal(state.state, 'idle');
  assert.equal(state.error, null);
  assert.equal(t.app.store.ignoreRunId, null);
  await cleanup();
});

test('a reset client that throws synchronously fails the reset instead of crashing', async () => {
  await goRunning();
  reset.throwSync = true;
  const res = await c.post('/api/v1/sim/reset', { save: false });
  assert.equal(res.status, 202);
  await sleep(10);
  const state = await simState();
  assert.equal(state.state, 'running');
  assert.equal(state.error?.code, 'RESET_FAILED');
  assert.equal(state.attempt, 1);
  await cleanup();
});

test('audit sim.reset has exactly the agreed keys and no text from the robot', async () => {
  await goRunning();
  const before = auditRows('sim.reset').length;
  assert.equal((await c.post('/api/v1/sim/reset', { save: true, map_name: 'ชื่อแผนที่ลับ' })).status, 202);
  reset.answer({ success: false, message: 'ROS_SECRET_MESSAGE' });
  await sleep(10);
  const rows = auditRows('sim.reset');
  assert.equal(rows.length, before + 1);
  const row = rows.at(-1);
  const after = JSON.parse(row.after);
  assert.deepEqual(Object.keys(after).sort(), ['attempt_ended', 'save', 'saved_mission_id', 'sim_session']);
  assert.equal(after.save, true);
  assert.equal(after.attempt_ended, 1);
  assert.equal(typeof after.saved_mission_id, 'number');
  assert.equal(row.target_id, 'Map1');
  assert.ok(!JSON.stringify(row).includes('ROS_SECRET_MESSAGE'));
  await cleanup();
});

test('save failed inside reset → mission stays ended → a second reset with save:true stores it with reason reset', async () => {
  await goRunning();
  const original = t.app.saver.save;
  t.app.saver.save = async () => { throw new Error('db down'); };
  try {
    assert.equal((await c.post('/api/v1/sim/reset', { save: true })).status, 500);
  } finally {
    t.app.saver.save = original;
  }
  assert.equal((await c.get('/api/v1/mission/current')).body.phase, 'ended');
  const res = await c.post('/api/v1/sim/reset', { save: true });
  assert.equal(res.status, 202, JSON.stringify(res.body));
  const saved = await c.get(`/api/v1/missions/${res.body.saved_mission_id}`);
  assert.equal(saved.body.env.end_reason, 'reset');
  assert.equal(saved.body.env.attempt, 1);
  await cleanup();
});

// api.md: "sim object (GET /sim/state, WS snapshot.sim, response ของ /sim/*)" includes reset_available.
test('POST /sim/start answers the full sim object (with reset_available) like api.md says', async () => {
  const res = await c.post('/api/v1/sim/start', START);
  assert.equal(res.status, 202);
  assert.equal(typeof res.body.reset_available, 'boolean', 'reset_available missing from /sim/start response');
  await cleanup();
});
