import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MissionAnalytics } from '../src/missions/analytics.js';
import { MissionRecorder } from '../src/missions/recorder.js';

const pose = (x, state = 'FOLLOW_LINE') => ({ x, y: 0, state });
const graph = [
  { id: 1, kind: 'JUNCTION', x: 0, y: 0, branches: { 0: { leads_to: { node: 2 } }, 1: { leads_to: { node: 3 } } } },
  { id: 2, kind: 'GOAL', x: 1, y: 0 }, { id: 3, kind: 'GOAL', x: 2, y: 0 },
];
const route = (id, exit = 0) => ({ phase: 'ROUTE', plan_id: id, reason: 'ROUTE_FOUND',
  route: [{ node: 1, x: 0, y: 0, exit_dir: exit, heading: 0 }], distance: 1 });
const team = (x, plan, state) => ({ goal_count: 2, routing_revision: 5,
  goals: [{ robot: 'mbot1', x: 1, y: 0 }, { robot: 'mbot2', x: 2, y: 0 }],
  junctions: graph, robots: { mbot1: pose(x, state) }, goal_plans: { mbot1: plan } });

test('recorder observes two spatially deduplicated goals and only explicit exploration completion', () => {
  let clock = 1000;
  const recorder = new MissionRecorder({ now: () => clock });
  recorder.begin({ world: 'two', robotCount: 1 });
  const first = team(0, { phase: 'EXPLORE' });
  first.goals.push({ robot: 'mbot3', x: 1.1, y: 0 });
  recorder.observe(first, null);
  let analysis = recorder.status().analysis;
  assert.equal(analysis.goals.length, 2);
  assert.deepEqual(analysis.goals.map((goal) => goal.goal_key), ['goal-1', 'goal-2']);
  assert.equal(analysis.goals[0].found_by, 'mbot1');
  assert.equal(analysis.all_goals_found_at, new Date(clock).toISOString());
  assert.equal(analysis.exploration_completed_at, null);
  clock = 2000;
  recorder.observe({ ...first, exploration_complete: true }, null);
  recorder.end();
  analysis = recorder.summary().analysis;
  assert.equal(analysis.exploration_completed_at, new Date(clock).toISOString());
  assert.equal(analysis.current_phase, 'ENDED');
  recorder.discard();
  assert.equal(recorder.status().analysis, null);
});

test('plans deduplicate snapshots and shrinking suffixes; replan and reaching retain separate runs', () => {
  let clock = 0;
  const analytics = new MissionAnalytics({ now: () => clock });
  const first = route(1);
  first.route.unshift({ node: 99, exit_dir: 0 });
  analytics.observe(team(0, first));
  clock = 1000; analytics.observe(team(0.2, route(1)));
  assert.equal(analytics.snapshot().routes.length, 1);
  assert.equal(analytics.snapshot().routes[0].nodes.length, 2);
  clock = 2000; analytics.observe(team(0.4, route(2, 1)));
  clock = 2500; analytics.observe(team(0.6, route(2, 1), 'GOAL_REACHED'));
  const analysis = analytics.snapshot();
  assert.deepEqual(analysis.routes.map((value) => value.goal_key), ['goal-1', 'goal-2']);
  assert.deepEqual(analysis.runs.map((value) => value.result), ['replanned', 'reached']);
  assert.equal(analysis.runs[0].elapsed_s, 2);
  assert.equal(analysis.runs[1].elapsed_s, 0.5);
  assert.ok(Math.abs(analysis.runs[0].actual_distance_m - 0.4) < 1e-9);
  assert.ok(Math.abs(analysis.runs[1].actual_distance_m - 0.2) < 1e-9);
  assert.notEqual(analysis.routes[0].route_key, analysis.routes[1].route_key);
  assert.equal(analysis.current_phase, 'COMPLETED');
});

test('wall elapsed, unknown movement and estimate, unknown route targets, snapshot isolation', () => {
  let clock = 5000;
  const analytics = new MissionAnalytics({ now: () => clock });
  const plan = { ...route(4), distance: undefined, route: [{ node: 500, exit_dir: 0 }] };
  const state = team(0, plan);
  analytics.observe(state);
  state.goal_plans.mbot1.route[0].node = 123;
  clock = 6000; analytics.observe(team(0.1, plan));
  const before = analytics.snapshot();
  assert.equal(before.runs[0].elapsed_s, 1);
  assert.equal(before.runs[0].result, null);
  assert.equal(before.runs[0].moving_s, null);
  assert.equal(before.runs[0].waiting_s, null);
  assert.equal(before.runs[0].clock_type, 'wall');
  assert.equal(before.runs[0].measurement_source, 'backend_observed');
  assert.equal(before.routes[0].planned_distance_m, null);
  assert.equal(before.routes[0].estimated_duration_s, null);
  assert.equal(before.routes[0].goal_key, null);
  assert.equal(before.routes[0].nodes[0].node, 500);
  before.routes[0].nodes[0].node = 999;
  clock = 6500; analytics.end();
  const after = analytics.snapshot();
  assert.equal(after.routes[0].nodes[0].node, 500);
  assert.equal(after.runs[0].result, 'stopped');
  assert.equal(before.runs[0].ended_at, null);
  assert.equal(after.runs[0].elapsed_s, 1.5);
});

test('pose teleports and invalid samples reset distance; contact gaps do not bridge travel', () => {
  let clock = 0;
  const analytics = new MissionAnalytics({ now: () => clock });
  analytics.observe(team(0, route(1)));
  clock = 500; analytics.observe(team(0.2, route(1)));
  clock = 1000; analytics.observe(team(10, route(1)));
  clock = 1500; analytics.observe(team(10.1, route(1)));
  clock = 2000; analytics.observe(team(NaN, route(1)));
  clock = 2500; analytics.observe(team(10.4, route(1)));
  clock = 5500; analytics.observe(team(10.5, route(1)));
  const snapshot = analytics.snapshot();
  assert.equal(snapshot.runs.length, 1);
  assert.equal(snapshot.runs[0].result, 'lost_contact');
  assert.equal(snapshot.runs[0].actual_distance_m, null);
  assert.equal(snapshot.runs[0].elapsed_s, 5.5);
  assert.notEqual(snapshot.runs[0].result, 'reached');
});

test('legacy goal, malformed observations and explicit plan revisions remain supported', () => {
  let clock = 0;
  const analytics = new MissionAnalytics({ now: () => clock });
  analytics.observe(null);
  analytics.observe({ goal_count: 0, junctions: [null], robots: { mbot1: null } });
  analytics.observe({ goal: { x: 1, y: 1, robot: 'mbot1' }, robots: { mbot1: pose(0) },
    goal_plans: { mbot1: { ...route(1), revision: 1 } } });
  clock = 1000;
  analytics.observe({ robots: { mbot1: pose(0.1) }, goal_plans: { mbot1: { ...route(1), revision: 2 } } });
  const snapshot = analytics.snapshot();
  assert.equal(snapshot.expected_goal_count, 1);
  assert.equal(snapshot.goals[0].goal_key, 'goal-1');
  assert.equal(snapshot.routes.length, 2);
  assert.equal(snapshot.routes[1].graph_revision, 2);
  assert.equal(snapshot.runs[0].result, 'replanned');
});

test('missing robots never imply completion and contact loss remains distinct from successful arrival', () => {
  let clock = 0;
  const analytics = new MissionAnalytics({ now: () => clock });
  const first = team(0, route(1));
  first.robots.mbot2 = pose(0);
  first.goal_plans.mbot2 = route(1, 1);
  analytics.observe(first);
  clock = 1000;
  analytics.observe(team(0.1, route(1), 'GOAL_REACHED'));
  assert.notEqual(analytics.snapshot().current_phase, 'COMPLETED');
  clock = 3000;
  analytics.observe(team(0.1, route(1), 'GOAL_REACHED'));
  const snapshot = analytics.snapshot();
  assert.deepEqual(snapshot.runs.map((run) => run.result), ['reached', 'lost_contact']);
  assert.notEqual(snapshot.current_phase, 'COMPLETED');
  clock = 4000;
  analytics.observe(first);
  assert.equal(analytics.snapshot().runs.length, 2);
});

test('unknown branch target stays unknown until graph evidence becomes available', () => {
  let clock = 0;
  const analytics = new MissionAnalytics({ now: () => clock });
  const missing = team(0, route(1));
  missing.junctions = [];
  analytics.observe(missing);
  assert.equal(analytics.snapshot().routes[0].goal_key, null);
  clock = 500;
  analytics.observe(team(0.1, route(1)));
  assert.equal(analytics.snapshot().routes[0].goal_key, 'goal-1');
  assert.equal(analytics.snapshot().runs[0].goal_key, 'goal-1');
  assert.equal(analytics.snapshot().routes.length, 1);
});

test('recorder requires the configured robot count before declaring completion', () => {
  let clock = 0;
  const recorder = new MissionRecorder({ now: () => clock });
  recorder.begin({ world: 'two-robots', robotCount: 2 });
  recorder.observe(team(0, route(1), 'GOAL_REACHED'));
  assert.notEqual(recorder.status().analysis.current_phase, 'COMPLETED');
  assert.equal(recorder.result(), 'part');
  clock = 1000;
  const both = team(0, route(1), 'GOAL_REACHED');
  both.robots.mbot2 = pose(1, 'GOAL_REACHED');
  recorder.observe(both);
  assert.equal(recorder.status().analysis.current_phase, 'COMPLETED');
  assert.equal(recorder.result(), 'ok');
});

test('each route captures actual starting pose and team graph updates do not split one robot plan', () => {
  let clock = 0;
  const analytics = new MissionAnalytics({ now: () => clock });
  analytics.observe(team(0.15, route(1)));
  clock = 500;
  analytics.observe({ ...team(0.25, route(1)), routing_revision: 6 });
  const first = analytics.snapshot();
  assert.equal(first.routes.length, 1);
  assert.equal(first.routes[0].graph_revision, 5);
  assert.equal(first.routes[0].start_x, 0.15);
  assert.equal(first.routes[0].start_y, 0);
  assert.ok(Math.abs(first.runs[0].actual_distance_m - 0.1) < 1e-9);
  clock = 1000;
  analytics.observe(team(NaN, route(2)));
  const second = analytics.snapshot();
  assert.equal(second.routes[1].start_x, null);
  assert.equal(second.routes[1].start_y, null);
  assert.equal(second.runs[1].actual_distance_m, null);
});

test('any missing, invalid or teleport sample makes distance unknown for the remainder of a run', () => {
  for (const problem of ['missing', 'invalid', 'teleport', 'gap']) {
    let clock = 0;
    const analytics = new MissionAnalytics({ now: () => clock });
    analytics.observe(team(0, route(1)));
    clock = 500;
    const next = team(problem === 'teleport' ? 10 : problem === 'invalid' ? NaN : 0.1, route(1));
    if (problem === 'missing') next.robots = {};
    if (problem === 'gap') clock = 3000;
    analytics.observe(next);
    assert.equal(analytics.snapshot().runs[0].actual_distance_m, null, problem);
    clock += 500; analytics.observe(team(0.2, route(1)));
    assert.equal(analytics.snapshot().runs[0].actual_distance_m, null, problem);
  }
});
