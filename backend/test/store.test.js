import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TelemetryStore } from '../src/modules/telemetry/store.js';

test('team snapshot and freshness', () => {
  const store = new TelemetryStore();
  assert.equal(store.team().received_at, null);
  store.ingest('/maze_team/state', JSON.stringify({ robots: { mbot1: { x: 1 } }, junctions: [], goal: null }));
  assert.equal(store.team().data.robots.mbot1.x, 1);
  assert.equal(store.health().team_state_fresh, true);
});

test('events keep increasing IDs and filter by after_id', () => {
  const store = new TelemetryStore();
  store.ingest('/maze_team/report', '{"robot":"mbot1","type":"JUNCTION"}');
  store.ingest('/mbot1/trail', '{"robot":"mbot1","type":"TRAIL"}');
  assert.deepEqual(store.events(20, 1).map((event) => event.id), [2]);
});

test('bad JSON is kept as a parse-error event, not a team state', () => {
  const store = new TelemetryStore();
  store.ingest('/maze_team/state', 'oops');
  assert.equal(store.team().received_at, null);
  assert.equal(store.events()[0].data.parse_error, true);
});

test('goals report partial discovery while the legacy goal is still null', () => {
  const store = new TelemetryStore();
  store.ingest('/maze_team/state', JSON.stringify({
    goal: null, goals: [{ x: 1, y: 2, robot: 'mbot4' }], goal_count: 2,
  }));
  const result = store.goals();
  assert.equal(result.found, true);
  assert.equal(result.found_count, 1);
  assert.equal(result.expected_count, 2);
  assert.equal(result.all_found, false);
});

const state = (data) => ['/maze_team/state', JSON.stringify(data)];

test('beginReset clears the run and drops states of the old run_id', () => {
  const store = new TelemetryStore();
  let teams = 0;
  store.on('team', () => { teams += 1; });
  store.ingest(...state({ run_id: 'a', robots: { mbot1: { x: 1, y: 1 } } }));
  assert.equal(teams, 1);
  store.beginReset('a');
  assert.deepEqual(store.team().data.robots, {});
  store.ingest(...state({ run_id: 'a', robots: { mbot1: { x: 2, y: 2 } } }));
  assert.equal(teams, 1);
  assert.deepEqual(store.team().data.robots, {});
  store.ingest(...state({ run_id: 'b', robots: { mbot1: { x: 0, y: 0 } } }));
  assert.equal(teams, 2);
  assert.equal(store.team().data.robots.mbot1.x, 0);
});

test('during reset a state without a string run_id is never taken as the new run', () => {
  const store = new TelemetryStore();
  let teams = 0;
  store.on('team', () => { teams += 1; });
  store.beginReset('a');
  store.ingest(...state({ robots: {} }));
  store.ingest(...state({ run_id: 42, robots: {} }));
  store.ingest(...state({ run_id: '', robots: {} }));
  assert.equal(teams, 0);
});

test('endReset and resetRun lift the filter', () => {
  const store = new TelemetryStore();
  let teams = 0;
  store.on('team', () => { teams += 1; });
  store.beginReset('a');
  store.endReset();
  store.ingest(...state({ robots: {} }));
  assert.equal(teams, 1);
  store.beginReset('a');
  store.resetRun();
  store.ingest(...state({ run_id: 'a', robots: {} }));
  assert.equal(teams, 2);
});
