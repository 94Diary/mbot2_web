// QA (sim run page, 2026-12-13): races around saving a finished round, odd world names, and parser cost.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { openDb } from '../src/db/index.js';
import { MissionRecorder } from '../src/missions/recorder.js';
import { SimResetClient } from '../src/sim/reset.js';
import { SimRunner } from '../src/sim/runner.js';
import { createWorldLayoutReader, parseWorldLayout } from '../src/sim/worldLayout.js';
import { loggedIn, makeUser, startTestApp } from './helpers.js';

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

// The first query of saveMission (robot prefs) can be held open or made to fail.
const PREFS_SQL = 'SELECT robot_ns, display_name, color FROM user_robot_prefs';
const gate = { mode: 'pass', hit: null, release: null };
function gatedDb() {
  const db = openDb();
  return {
    ...db,
    prepare(sql) {
      const stmt = db.prepare(sql);
      if (!sql.startsWith(PREFS_SQL)) return stmt;
      return {
        ...stmt,
        all: async (...args) => {
          if (gate.mode === 'fail') throw new Error('db down');
          if (gate.mode === 'hold') {
            await new Promise((resolve) => { gate.release = resolve; gate.hit?.(); });
          }
          return stmt.all(...args);
        },
      };
    },
  };
}

const T0 = Date.parse('2026-12-13T08:00:00.000Z');
const clock = { t: T0 };
const START = { count: 1, world: 'Map1', build: false, headless: true };
let t;
let ann;
let c;

before(async () => {
  const reset = new SimResetClient();
  reset.attach({ available: () => true, call: () => new Promise(() => {}) });
  t = await startTestApp({
    db: gatedDb(), runner: fakeRunner(), simReset: reset, resetTimeouts: { callMs: 300, linkMs: 300 },
    listWorlds: () => ['Map1'], recorder: new MissionRecorder({ now: () => clock.t }),
  });
  ann = await makeUser(t.db, 'qa_ann');
  c = await loggedIn(t.base, ann);
});
after(() => t.close());

const team = (state = 'SEARCH') => t.app.store.ingest('/maze_team/state', JSON.stringify({
  run_id: 'r1', junctions: [], robots: { mbot1: { x: 0, y: 0, state } },
}));
const mission = async () => (await c.get('/api/v1/mission/current')).body;
const total = async () => (await c.get('/api/v1/missions')).body.total;

async function finishedRound() {
  clock.t = T0;
  assert.equal((await c.post('/api/v1/sim/start', START)).status, 202);
  team();
  clock.t = T0 + 85_000;
  team('GOAL_REACHED');
  clock.t = T0 + 200_000;
  assert.ok((await mission()).finished_at);
}
async function cleanup() {
  gate.mode = 'pass';
  await c.post('/api/v1/sim/stop?wait=1');
  await c.post('/api/v1/mission/discard');
}

test('while a finished-round save is in flight: reset, discard and a second save get 409 SAVING', async () => {
  await finishedRound();
  const before = await total();
  gate.mode = 'hold';
  const hit = new Promise((resolve) => { gate.hit = resolve; });
  const saving = c.post('/api/v1/mission/save', {});
  await hit;
  for (const [path, body] of [['/api/v1/sim/reset', { save: false }], ['/api/v1/mission/discard', undefined], ['/api/v1/mission/save', {}]]) {
    const res = await c.post(path, body);
    assert.equal(res.status, 409, path);
    assert.equal(res.body.error.code, 'SAVING', path);
  }
  assert.equal((await c.get('/api/v1/sim/state')).body.state, 'running');
  gate.release();
  assert.equal((await saving).status, 201);
  assert.equal(await total(), before + 1);
  assert.equal((await mission()).phase, 'idle');
  await cleanup();
});

test('stop while a finished-round save is in flight still stores exactly one mission', async () => {
  await finishedRound();
  const before = await total();
  gate.mode = 'hold';
  const hit = new Promise((resolve) => { gate.hit = resolve; });
  const saving = c.post('/api/v1/mission/save', {});
  await hit;
  assert.equal((await c.post('/api/v1/sim/stop?wait=1')).status, 202);
  gate.release();
  const res = await saving;
  assert.equal(res.status, 201);
  assert.equal(await total(), before + 1);
  assert.equal((await mission()).phase, 'idle');
  const saved = (await c.get(`/api/v1/missions/${res.body.id}`)).body;
  assert.equal(saved.env.end_reason, 'finished');
  assert.equal(saved.duration_s, 85);
  await cleanup();
});

test('a DB failure after closing the round leaves it ended (not lost) and a retry saves it', async () => {
  await finishedRound();
  gate.mode = 'fail';
  const failed = await c.post('/api/v1/mission/save', {});
  assert.equal(failed.status, 500);
  const m = await mission();
  assert.equal(m.phase, 'ended');
  assert.ok(m.finished_at, 'the clock stays stopped');
  assert.equal((await c.get('/api/v1/sim/state')).body.state, 'running');
  gate.mode = 'pass';
  const retry = await c.post('/api/v1/mission/save', {});
  assert.equal(retry.status, 201);
  const saved = (await c.get(`/api/v1/missions/${retry.body.id}`)).body;
  assert.equal(saved.env.end_reason, 'finished');
  assert.equal(saved.duration_s, 85);
  assert.equal(saved.robots[0].goal_elapsed_s, 85);
  await cleanup();
});

test('layout reader refuses odd names even when called directly (defence behind listWorlds)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-worlds-'));
  try {
    writeFileSync(join(dir, 'Map1.sdf'), '<sdf/>');
    const reader = createWorldLayoutReader({ dir });
    for (const name of ['../Map1', '..', 'Map1.sdf', 'Map1\0', 'Map1/', '', 'Map 1', 'ม1']) {
      await assert.rejects(reader.read(name), (e) => e.status === 404, JSON.stringify(name.slice(0, 20)));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('layout route: encoded, long and case-changed names are 404', async () => {
  for (const name of ['%2e%2e', '%2E%2E%2F%2E%2E%2Fetc%2Fpasswd', 'Map1%00', 'Map1%2F', 'MAP1', 'a'.repeat(3000), '.%2e']) {
    const res = await c.get(`/api/v1/sim/worlds/${name}/layout`);
    assert.equal(res.status, 404, name.slice(0, 30));
  }
});

// spec §10: "parser เป็นลูปเชิงเส้น". A broken file under the 2 MB cap must not block the event loop.
test('parser stays near-linear on malformed input under the size cap', () => {
  for (const text of ['<a'.repeat(100_000), `${'<a>'.repeat(30_000)}${'</b>'.repeat(30_000)}`]) {
    const t0 = performance.now();
    parseWorldLayout(text);
    const ms = performance.now() - t0;
    assert.ok(ms < 1000, `${text.length} chars took ${Math.round(ms)} ms`);
  }
});


// Recheck M1: every visual copies the whole model/link chain, so deep nesting × many visuals grows as depth × visuals.
// '<model>' x100k + 15k visuals (1.7 MB, under the cap) ran the process out of heap (OOM abort) on 2026-12-13.
test('parser stays near-linear with deep nesting and many visuals', () => {
  const visual = '<visual><geometry><box><size>1 1 1</size></box></geometry></visual>';
  const text = '<model>'.repeat(25_000) + visual.repeat(2_500);
  const t0 = performance.now();
  parseWorldLayout(text);
  const ms = performance.now() - t0;
  assert.ok(ms < 500, `${text.length} chars took ${Math.round(ms)} ms`);
});

// Discard ownership (2026-12-13): /mission/discard checks the owner, but other member routes still drop the round.
test('another member cannot drop an unsaved finished round through /sim/reset {save:false}', { todo: 'deferred 2026-12-13: shared sim, see docs/decisions.md §12' }, async () => {
  const bob = await loggedIn(t.base, await makeUser(t.db, 'qa_bob_reset'));
  await finishedRound();
  assert.equal((await bob.post('/api/v1/mission/discard')).status, 403);
  const res = await bob.post('/api/v1/sim/reset', { save: false });
  const m = await mission();
  await cleanup();
  assert.equal(res.status, 403, `reset by a non-owner answered ${res.status}; round is now ${m.phase}`);
});

test('another member cannot drop an unsaved ended round by stopping and starting a new sim', { todo: 'deferred 2026-12-13: shared sim, see docs/decisions.md §12' }, async () => {
  const bob = await loggedIn(t.base, await makeUser(t.db, 'qa_bob_start'));
  await finishedRound();
  assert.equal((await bob.post('/api/v1/sim/stop?wait=1')).status, 202);
  assert.equal((await mission()).phase, 'ended');
  const start = await bob.post('/api/v1/sim/start', START);
  const m = await mission();
  await bob.post('/api/v1/sim/stop?wait=1');
  await cleanup();
  assert.notEqual(start.status, 202, `start by a non-owner answered ${start.status}; old round dropped (now ${m.phase}, started_by ${m.started_by})`);
});
