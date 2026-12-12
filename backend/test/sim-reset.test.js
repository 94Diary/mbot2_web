import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { SimRunner } from '../src/sim/runner.js';

function fakeSpawner() {
  const calls = [];
  let nextPid = 1000;
  const spawn = (cmd, args, opts) => {
    const child = new EventEmitter();
    child.pid = nextPid++;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    calls.push({ cmd, args, opts, child });
    return child;
  };
  const kill = (_pid, signal) => { if (signal === 'SIGINT') setImmediate(() => calls.at(-1).child.emit('exit', 0)); };
  return { spawn, kill, calls };
}

const START = { count: 2, world: 'W', build: false, headless: true, simSession: 3 };

function runningRunner() {
  const fake = fakeSpawner();
  const runner = new SimRunner({ wsPath: '/ws', spawn: fake.spawn, kill: fake.kill });
  runner.start(START);
  runner.markLinked();
  return runner;
}

test('start sets attempt 1 and keeps sim_session; idle has nulls', () => {
  const fake = fakeSpawner();
  const runner = new SimRunner({ wsPath: '/ws', spawn: fake.spawn, kill: fake.kill });
  assert.equal(runner.state().attempt, null);
  assert.equal(runner.state().sim_session, null);
  assert.equal(runner.state().reset_started_at, null);
  runner.start(START);
  assert.equal(runner.state().sim_session, 3);
  assert.equal(runner.state().attempt, 1);
});

test('enterResetting only from running', () => {
  const fake = fakeSpawner();
  const runner = new SimRunner({ wsPath: '/ws', spawn: fake.spawn, kill: fake.kill });
  runner.start(START);
  assert.throws(() => runner.enterResetting(), (e) => e.status === 409 && e.code === 'NOT_RUNNING');
  runner.markLinked();
  runner.enterResetting();
  assert.equal(runner.state().state, 'resetting');
  assert.ok(!Number.isNaN(Date.parse(runner.state().reset_started_at)));
  assert.throws(() => runner.enterResetting(), (e) => e.status === 409 && e.code === 'BUSY');
});

test('finishReset bumps attempt and emits running', () => {
  const runner = runningRunner();
  let runs = 0;
  runner.on('running', () => { runs += 1; });
  assert.equal(runner.finishReset(), false);
  runner.enterResetting();
  assert.equal(runner.finishReset(), true);
  assert.equal(runs, 1);
  assert.equal(runner.state().state, 'running');
  assert.equal(runner.state().attempt, 2);
  assert.equal(runner.state().reset_started_at, null);
});

test('failReset returns to running with RESET_FAILED and no running event', () => {
  const runner = runningRunner();
  let runs = 0;
  runner.on('running', () => { runs += 1; });
  runner.failReset('x');
  assert.equal(runner.state().error, null);
  runner.enterResetting();
  runner.failReset('set_pose ไม่สำเร็จ');
  assert.equal(runner.state().state, 'running');
  assert.equal(runner.state().error.code, 'RESET_FAILED');
  assert.equal(runner.state().attempt, 1);
  assert.equal(runs, 0);
  runner.enterResetting();
  runner.finishReset();
  assert.equal(runner.state().error, null);
});

test('cancelReset returns to running without bumping attempt', () => {
  const runner = runningRunner();
  let runs = 0;
  runner.on('running', () => { runs += 1; });
  runner.enterResetting();
  runner.cancelReset();
  assert.equal(runner.state().state, 'running');
  assert.equal(runner.state().attempt, 1);
  assert.equal(runner.state().reset_started_at, null);
  assert.equal(runs, 0);
});

test('stop during resetting ends as idle and emits ended stopped', async () => {
  const runner = runningRunner();
  const ended = [];
  runner.on('ended', (e) => ended.push(e));
  runner.enterResetting();
  await runner.stop();
  assert.equal(runner.state().state, 'idle');
  assert.equal(runner.state().attempt, null);
  assert.deepEqual(ended, [{ reason: 'stopped' }]);
});

import { RESET_SERVICE, SimResetClient, rosResetImpl, validateReset } from '../src/sim/reset.js';

test('SimResetClient: unattached is unavailable and call rejects', async () => {
  const client = new SimResetClient();
  assert.equal(client.available(), false);
  await assert.rejects(client.call(100), /ROS ยังไม่เชื่อม/);
  client.attach({ available: () => true, call: async () => ({ success: true, message: '' }) });
  assert.equal(client.available(), true);
  assert.deepEqual(await client.call(100), { success: true, message: '' });
  client.detach();
  assert.equal(client.available(), false);
});

test('SimResetClient: available() is false when the ROS check throws', () => {
  const client = new SimResetClient();
  client.attach({ available: () => { throw new Error('node destroyed'); }, call: async () => ({}) });
  assert.equal(client.available(), false);
});

test('rosResetImpl sends an empty request with the timeout and trims the message', async () => {
  const seen = [];
  const fake = {
    isServiceServerAvailable: () => true,
    sendRequestAsync: async (req, opts) => { seen.push([req, opts]); return { success: true, message: 'x'.repeat(300) }; },
  };
  const impl = rosResetImpl(fake);
  assert.equal(impl.available(), true);
  const result = await impl.call(10000);
  assert.deepEqual(seen[0][0], {});
  assert.equal(seen[0][1].timeout, 10000);
  assert.equal(result.success, true);
  assert.equal(result.message.length, 200);
});

test('validateReset', () => {
  const fields = (body, key) => assert.throws(() => validateReset(body),
    (e) => e.status === 400 && e.code === 'VALIDATION' && typeof e.fields?.[key] === 'string');
  fields({ save: 'yes' }, 'save');
  fields({ save: true, map_name: 'a'.repeat(61) }, 'map_name');
  fields({ save: true, map_name: 5 }, 'map_name');
  for (const bad of [null, [], 'x', 5]) assert.throws(() => validateReset(bad), (e) => e.status === 400);
  assert.deepEqual(validateReset({ save: true, map_name: '   ' }), { save: true, mapName: null });
  assert.deepEqual(validateReset({ save: true, map_name: ' ชื่อ ' }), { save: true, mapName: 'ชื่อ' });
  assert.deepEqual(validateReset({ save: true }), { save: true, mapName: null });
  assert.deepEqual(validateReset({ save: false, map_name: 'a'.repeat(99) }), { save: false, mapName: null });
});

test('service name is a constant', () => {
  assert.equal(RESET_SERVICE, '/maze_sim/reset');
});
