import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MissionRecorder, elapsedSeconds } from '../src/missions/recorder.js';
import { getMission, saveMission } from '../src/missions/repo.js';
import { openDb } from '../src/db/index.js';
import { makeUser } from './helpers.js';

const T0 = Date.parse('2026-12-13T08:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();
const goal = (...names) => ({ robots: Object.fromEntries(['mbot1', 'mbot2'].map((n) => [n, { x: 0, y: 0, state: names.includes(n) ? 'GOAL_REACHED' : 'SEARCH' }])) });

function started(robotCount = 2) {
  const clock = { t: T0 };
  const rec = new MissionRecorder({ now: () => clock.t });
  rec.begin({ world: 'Map1', robotCount, startedBy: 'u1' });
  return { rec, clock };
}

test('goal_elapsed_s per robot', () => {
  const { rec, clock } = started();
  clock.t = T0 + 85_100;
  rec.observe(goal('mbot1'), {});
  assert.deepEqual(rec.status().goal_elapsed_s, { mbot1: 85.1 });
  assert.equal(rec.status().finished_at, null);
});

test('finished_at when all reached, and it never moves', () => {
  const { rec, clock } = started();
  clock.t = T0 + 85_100;
  rec.observe(goal('mbot1'), {});
  clock.t = T0 + 133_400;
  rec.observe(goal('mbot1', 'mbot2'), {});
  assert.equal(rec.status().finished_at, iso(T0 + 133_400));
  clock.t = T0 + 150_000;
  rec.observe(goal('mbot1', 'mbot2'), {});
  assert.equal(rec.status().finished_at, iso(T0 + 133_400));
});

test('duration_s stops at finish while ended_at is the real end', () => {
  const { rec, clock } = started();
  clock.t = T0 + 133_400;
  rec.observe(goal('mbot1', 'mbot2'), {});
  clock.t = T0 + 220_000;
  rec.end();
  const s = rec.summary();
  assert.equal(s.duration_s, 133);
  assert.equal(s.ended_at, iso(T0 + 220_000));
});

test('duration_s without finish runs to the end', () => {
  const { rec, clock } = started();
  clock.t = T0 + 100_000;
  rec.observe(goal('mbot1'), {});
  clock.t = T0 + 220_000;
  rec.end();
  assert.equal(rec.summary().duration_s, 220);
  assert.equal(rec.status().finished_at, null);
});

test('discard clears finish', () => {
  const { rec, clock } = started();
  clock.t = T0 + 5000;
  rec.observe(goal('mbot1', 'mbot2'), {});
  assert.ok(rec.status().finished_at);
  rec.discard();
  rec.begin({ world: 'Map1', robotCount: 2, startedBy: 'u1' });
  assert.equal(rec.status().finished_at, null);
  assert.deepEqual(rec.status().goal_elapsed_s, {});
});

test('idle status has no finish or times', () => {
  const rec = new MissionRecorder();
  assert.equal(rec.status().finished_at, null);
  assert.deepEqual(rec.status().goal_elapsed_s, {});
});

test('elapsedSeconds', () => {
  assert.equal(elapsedSeconds('2026-12-13T08:00:00.000Z', '2026-12-13T08:01:25.100Z'), 85.1);
  assert.equal(elapsedSeconds('2026-12-13T08:00:00.000Z', null), null);
  assert.equal(elapsedSeconds('bad', '2026-12-13T08:00:00.000Z'), null);
  assert.equal(elapsedSeconds('2026-12-13T08:01:00.000Z', '2026-12-13T08:00:00.000Z'), 0);
});

test('getMission adds goal_elapsed_s', async () => {
  const db = openDb();
  const user = await makeUser(db, 'times');
  const { rec, clock } = started();
  clock.t = T0 + 85_100;
  rec.observe(goal('mbot1'), {});
  clock.t = T0 + 90_000;
  rec.end();
  const id = await saveMission(db, user.id, rec.summary());
  const m = await getMission(db, id);
  const by = Object.fromEntries(m.robots.map((r) => [r.robot_ns, r.goal_elapsed_s]));
  assert.deepEqual(by, { mbot1: 85.1, mbot2: null });
});
