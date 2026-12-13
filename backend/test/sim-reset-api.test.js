import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { MissionRecorder } from '../src/missions/recorder.js';
import { deleteMission, saveMission } from '../src/missions/repo.js';
import { SimResetClient } from '../src/sim/reset.js';
import { SimRunner } from '../src/sim/runner.js';
import { client, loggedIn as login, makeUser, startTestApp } from './helpers.js';

function fakeRunner() {
  const spawn = () => {
    const child = new EventEmitter();
    child.pid = 4242;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    spawn.child = child;
    return child;
  };
  const kill = (_pid, signal) => { if (signal === 'SIGINT') setImmediate(() => spawn.child.emit('exit', 0)); };
  return new SimRunner({ wsPath: '/ws', spawn, kill });
}

/** A reset client whose answers the test decides. */
function fakeReset() {
  const ctl = { client: new SimResetClient(), calls: [], pending: [], available: true };
  ctl.client.attach({
    available: () => ctl.available,
    call: (ms) => new Promise((resolve, reject) => { ctl.calls.push(ms); ctl.pending.push({ resolve, reject }); }),
  });
  ctl.answer = (value, index = ctl.pending.length - 1) => ctl.pending[index].resolve(value);
  ctl.fail = (error, index = ctl.pending.length - 1) => ctl.pending[index].reject(error);
  return ctl;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(5);
  }
  assert.fail('condition not met in time');
}

// One login per user: the auth rate limit would refuse a login in every test.
const sessions = new Map();
async function loggedIn(base, user) {
  if (!sessions.has(user.id)) sessions.set(user.id, await login(base, user));
  return sessions.get(user.id);
}

const START = { count: 2, world: 'Map1', build: false, headless: true };
let t;
let reset;
let ann;
let bob;

before(async () => {
  reset = fakeReset();
  t = await startTestApp({
    runner: fakeRunner(), simReset: reset.client, resetTimeouts: { callMs: 300, linkMs: 300 }, listWorlds: () => ['Map1'],
  });
  ann = await makeUser(t.db, 'ann');
  bob = await makeUser(t.db, 'bob');
});
after(() => t.close());

const team = (runId) => t.app.store.ingest('/maze_team/state', JSON.stringify({
  ...(runId === null ? {} : { run_id: runId }), junctions: [],
  robots: { mbot1: { x: 0, y: 0, state: 'SEARCH' }, mbot2: { x: 1, y: 1, state: 'SEARCH' } },
}));
const simState = async (c) => (await c.get('/api/v1/sim/state')).body;
const mission = async (c) => (await c.get('/api/v1/mission/current')).body;
const auditRows = (action) => t.db.prepare('SELECT * FROM audit_log WHERE action = ?').all(action);

async function goRunning(c, runId = 'r1') {
  const started = await c.post('/api/v1/sim/start', START);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  team(runId);
  assert.equal((await simState(c)).state, 'running');
  return started.body;
}

async function cleanup(c) {
  await c.post('/api/v1/sim/stop?wait=1');
  await c.post('/api/v1/mission/discard');
  reset.calls.length = 0;
  reset.pending.length = 0;
  reset.available = true;
}

test('reset needs a session', async () => {
  const res = await client(t.base).post('/api/v1/sim/reset', { save: false });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'UNAUTHENTICATED');
});

test('reset is refused unless running; body is validated', async () => {
  const c = await loggedIn(t.base, ann);
  assert.equal((await c.post('/api/v1/sim/reset', { save: false })).body.error.code, 'NOT_RUNNING');
  await c.post('/api/v1/sim/start', START);
  const launching = await c.post('/api/v1/sim/reset', { save: false });
  assert.equal(launching.status, 409);
  assert.equal(launching.body.error.code, 'NOT_RUNNING');
  await cleanup(c);
  for (const body of [{}, { save: 1 }, { save: true, map_name: 'a'.repeat(61) }, [], 'x']) {
    const res = await c.post('/api/v1/sim/reset', body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.body.error.code, 'VALIDATION');
  }
});

test('unavailable service or missing run_id → 503 and nothing changes', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  reset.available = false;
  const res = await c.post('/api/v1/sim/reset', { save: true });
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'RESET_UNAVAILABLE');
  assert.equal((await mission(c)).phase, 'recording');
  assert.equal((await simState(c)).state, 'running');
  assert.equal((await simState(c)).reset_available, false);
  assert.equal(auditRows('sim.reset').length, 0);
  assert.equal(reset.calls.length, 0);
  await cleanup(c);

  await goRunning(c, null);
  const noRun = await c.post('/api/v1/sim/reset', { save: false });
  assert.equal(noRun.status, 503);
  assert.equal(noRun.body.error.code, 'RESET_UNAVAILABLE');
  assert.equal((await mission(c)).phase, 'recording');
  assert.equal(reset.calls.length, 0);
  await cleanup(c);
});

test('save and reset: mission stored with reason reset, new lap starts after new run_id', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  const res = await c.post('/api/v1/sim/reset', { save: true, map_name: 'รอบแรก' });
  assert.equal(res.status, 202, JSON.stringify(res.body));
  assert.equal(res.body.state, 'resetting');
  assert.equal(typeof res.body.saved_mission_id, 'number');
  assert.equal(reset.calls.length, 1);
  assert.equal(reset.calls[0], 300);
  const saved = (await c.get(`/api/v1/missions/${res.body.saved_mission_id}`)).body;
  assert.equal(saved.env.end_reason, 'reset');
  assert.equal(saved.env.sim_session, res.body.sim_session);
  assert.equal(saved.env.attempt, 1);
  assert.equal(saved.map_name, 'รอบแรก');
  reset.answer({ success: true, message: '' });
  await sleep(20);
  assert.equal((await simState(c)).state, 'resetting');
  team('r1');
  assert.equal((await simState(c)).state, 'resetting');
  team('r2');
  const after = await simState(c);
  assert.equal(after.state, 'running');
  assert.equal(after.attempt, 2);
  const current = await mission(c);
  assert.equal(current.phase, 'recording');
  assert.equal(current.attempt, 2);
  assert.equal(auditRows('sim.reset').length, 1);
  assert.equal(auditRows('mission.save').length, 1);
  const audit = auditRows('sim.reset')[0];
  assert.equal(audit.target_type, 'sim');
  assert.equal(audit.target_id, 'Map1');
  assert.deepEqual(JSON.parse(audit.after), {
    save: true, sim_session: after.sim_session, attempt_ended: 1, saved_mission_id: res.body.saved_mission_id,
  });
  await cleanup(c);
});

test('discard and reset stores nothing', async () => {
  const c = await loggedIn(t.base, ann);
  const before = (await c.get('/api/v1/missions')).body.total;
  const rows = auditRows('sim.reset').length;
  await goRunning(c);
  const res = await c.post('/api/v1/sim/reset', { save: false });
  assert.equal(res.status, 202);
  assert.equal(res.body.saved_mission_id, null);
  assert.equal((await c.get('/api/v1/missions')).body.total, before);
  assert.equal(auditRows('sim.reset').length, rows + 1);
  await cleanup(c);
});

test('second reset while resetting → 409 BUSY', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  assert.equal((await c.post('/api/v1/sim/reset', { save: false })).status, 202);
  const again = await c.post('/api/v1/sim/reset', { save: false });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'BUSY');
  await cleanup(c);
});

test('robot refuses: running again with RESET_FAILED, no recording, attempt unchanged, can retry', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  await c.post('/api/v1/sim/reset', { save: false });
  reset.answer({ success: false, message: 'set_pose mbot2 ไม่สำเร็จ' });
  await until(async () => (await simState(c)).state === 'running');
  const state = await simState(c);
  assert.equal(state.error.code, 'RESET_FAILED');
  assert.match(state.error.message, /set_pose/);
  assert.equal(state.attempt, 1);
  assert.equal((await mission(c)).phase, 'idle');
  const save = await c.post('/api/v1/sim/reset', { save: true });
  assert.equal(save.status, 409);
  assert.equal(save.body.error.code, 'NOTHING_TO_SAVE');
  team('r1'); // the robot keeps publishing its (unchanged) run
  assert.equal((await c.post('/api/v1/sim/reset', { save: false })).status, 202);
  await cleanup(c);
});

test('call timeout and missing new run both fail the reset', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  await c.post('/api/v1/sim/reset', { save: false });
  reset.fail(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
  await until(async () => (await simState(c)).state === 'running');
  assert.equal((await simState(c)).error.code, 'RESET_FAILED');
  team('r1');
  await c.post('/api/v1/sim/reset', { save: false });
  reset.answer({ success: true, message: '' });
  await until(async () => (await simState(c)).state === 'running');
  const state = await simState(c);
  assert.equal(state.error.code, 'RESET_FAILED');
  assert.equal(state.attempt, 1);
  await cleanup(c);
});

test('stop while resetting wins over a late robot answer', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  await c.post('/api/v1/sim/reset', { save: false });
  assert.equal((await c.post('/api/v1/sim/stop?wait=1')).status, 202);
  assert.equal((await simState(c)).state, 'idle');
  await c.post('/api/v1/sim/start', START);
  assert.equal((await simState(c)).state, 'launching');
  team('r9');
  const state = await simState(c);
  assert.equal(state.state, 'running');
  assert.equal(state.attempt, 1);
  assert.equal((await mission(c)).attempt, 1);
  // A second reset is under way when the first (stale) answer finally arrives.
  assert.equal((await c.post('/api/v1/sim/reset', { save: false })).status, 202);
  reset.answer({ success: false, message: 'stale' }, 0);
  await sleep(20);
  assert.equal((await simState(c)).state, 'resetting');
  reset.answer({ success: true, message: '' }, 1);
  team('r10');
  const done = await simState(c);
  assert.equal(done.state, 'running');
  assert.equal(done.attempt, 2);
  assert.equal(done.error, null);
  await cleanup(c);
});

test('stop during the save inside reset: 202 with the saved id and no ROS call', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  const original = t.app.saver.save;
  t.app.saver.save = async (...args) => {
    await t.app.runner.stop();
    return original(...args);
  };
  try {
    const res = await c.post('/api/v1/sim/reset', { save: true });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    assert.equal(typeof res.body.saved_mission_id, 'number');
    assert.equal(reset.calls.length, 0);
    assert.equal((await simState(c)).state, 'idle');
  } finally {
    t.app.saver.save = original;
  }
  await cleanup(c);
});

test('save failing before the robot call returns to running and rethrows', async () => {
  const c = await loggedIn(t.base, ann);
  await goRunning(c);
  const original = t.app.saver.save;
  t.app.saver.save = async () => { throw new Error('db down'); };
  try {
    const res = await c.post('/api/v1/sim/reset', { save: true });
    assert.equal(res.status, 500);
    assert.equal((await simState(c)).state, 'running');
    assert.equal((await simState(c)).attempt, 1);
    assert.equal(reset.calls.length, 0);
    assert.equal((await mission(c)).phase, 'ended');
  } finally {
    t.app.saver.save = original;
  }
  await cleanup(c);
});

test('another member: save:true is 403 and nothing changes; save:false is allowed', async () => {
  const a = await loggedIn(t.base, ann);
  const b = await loggedIn(t.base, bob);
  await goRunning(a);
  const denied = await b.post('/api/v1/sim/reset', { save: true });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'FORBIDDEN');
  assert.equal((await simState(a)).state, 'running');
  assert.equal((await mission(a)).phase, 'recording');
  assert.equal(reset.calls.length, 0);
  assert.equal((await b.post('/api/v1/sim/reset', { save: false })).status, 202);
  await cleanup(a);
});

test('sim_session counts per user and continues from saved missions', async () => {
  const dee = await makeUser(t.db, 'dee');
  const eve = await makeUser(t.db, 'eve');
  const d = await loggedIn(t.base, dee);
  const e = await loggedIn(t.base, eve);
  const first = await d.post('/api/v1/sim/start', { ...START, sim_session: 99 });
  assert.equal(first.body.sim_session, 1);
  assert.equal(first.body.attempt, 1);
  await cleanup(d);
  assert.equal((await d.post('/api/v1/sim/start', START)).body.sim_session, 2);
  await cleanup(d);
  const rec = new MissionRecorder();
  rec.begin({ world: 'Map1', robotCount: 1, simSession: 5, attempt: 1, env: {} });
  rec.end('reset');
  await deleteMission(t.db, await saveMission(t.db, eve.id, rec.summary()));
  assert.equal((await e.post('/api/v1/sim/start', START)).body.sim_session, 6);
  await cleanup(e);
});

test('snapshot and /sim/state expose reset_available', async () => {
  const c = await loggedIn(t.base, ann);
  assert.equal((await simState(c)).reset_available, true);
  assert.equal(t.app.service.snapshot().sim.reset_available, true);
  reset.available = false;
  assert.equal((await simState(c)).reset_available, false);
  assert.equal(t.app.service.snapshot().sim.reset_available, false);
  reset.available = true;
});
