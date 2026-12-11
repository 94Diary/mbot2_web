import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveMission, getMission } from '../src/missions/repo.js';
import { compareRoutes } from '../src/missions/analyticsRepo.js';
import { client, loggedIn, makeUser, startTestApp } from './helpers.js';

const started = '2026-01-01T00:00:00.000Z';
const ended = '2026-01-01T00:01:00.000Z';
function summary(analysis) {
  return {
    source: 'sim', world: 'Map1', robot_count: 2, result: 'ok', started_at: started, ended_at: ended,
    duration_s: 60, junction_count: 2, dead_end_count: 0, env: {}, map: {}, log: [],
    robots: [{ robot_ns: 'mbot1', reached_goal_at: ended, distance_m: 8 },
      { robot_ns: 'mbot2', reached_goal_at: ended, distance_m: 6 }],
    ...(analysis ? { analysis } : {}),
  };
}
function analysis() {
  const route = (key, robot, goal, start = 0) => ({ route_key: key, robot_ns: robot, goal_key: goal,
    start_node: start, start_x: start == null ? null : 0, start_y: start == null ? null : 0, graph_revision: 2, plan_id: 1, nodes: [0, 1, 2], planned_distance_m: 4, estimated_duration_s: null });
  const run = (key, robot, goal, elapsed, distance, extras = {}) => ({ route_key: key, robot_ns: robot, goal_key: goal,
    started_at: started, ended_at: ended, elapsed_s: elapsed, actual_distance_m: distance,
    moving_s: null, waiting_s: null, result: 'reached', clock_type: 'wall', measurement_source: 'backend_observed', ...extras });
  return {
    expected_goal_count: 2, current_phase: 'ENDED', exploration_completed_at: started, all_goals_found_at: ended,
    goals: [{ goal_key: 'g1', x: 1, y: 2, found_by: 'mbot1', found_at: started },
      { goal_key: 'g2', x: 3, y: 4, found_by: 'mbot2', found_at: ended }],
    routes: [route('same-key', 'mbot1', 'g1'), route('second-key', 'mbot2', 'g1'),
      route('other-goal', 'mbot1', 'g2'), route('unknown-start', 'mbot2', 'g2', null)],
    runs: [run('same-key', 'mbot1', 'g1', 10, 4), run('same-key', 'mbot1', 'g1', 20, 8),
      run('second-key', 'mbot2', 'g1', 5, 4, { moving_s: 4, waiting_s: 1, measurement_source: 'robot_reported' }),
      run('second-key', 'mbot2', 'g1', 2, 4, { clock_type: 'sim' }),
      run('same-key', 'mbot1', 'g1', 1, 4, { result: 'replanned' }),
      run('other-goal', 'mbot1', 'g2', 30, 5), run('unknown-start', 'mbot2', 'g2', 8, 4)],
    phases: [{ robot_ns: null, phase: 'EXPLORING', at: started, reason: 'mission_start' },
      { robot_ns: 'mbot1', phase: 'RETURNING', at: ended, reason: null }],
  };
}

test('mission analytics persist goals, robot assignments, routes, timings and phases', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'analytics');
    const id = await saveMission(t.db, user.id, summary(analysis()));
    const detail = await getMission(t.db, id);
    assert.equal(detail.analysis.expected_goal_count, 2);
    assert.equal(detail.analysis.goals.length, 2);
    assert.equal(detail.analysis.routes.length, 4);
    assert.equal(detail.analysis.runs.length, 7);
    assert.deepEqual(detail.analysis.routes[0].nodes, [0, 1, 2]);
    assert.equal(detail.analysis.phases[0].robot_ns, null);
    assert.equal(detail.analysis.routes[0].estimated_duration_s, null);
    const target = detail.analysis.goals.find((g) => g.goal_key === 'g2');
    assert.equal(detail.robots.find((r) => r.robot_ns === 'mbot1').assigned_goal_id, target.id);
    assert.equal(detail.robots.find((r) => r.robot_ns === 'mbot1').reached_goal_id, target.id);
    const result = compareRoutes(detail.analysis);
    assert.equal(result.groups.length, 4);
    assert.equal(result.incomparable_runs.length, 1);
    const group = result.groups.find((g) => g.clock_type === 'wall' && g.goal_id !== target.id && g.measurement_source === 'backend_observed');
    assert.equal(group.start_node, 0);
    assert.equal(group.successful_runs, 2);
    assert.equal(group.avg_elapsed_s, 15);
    assert.equal(group.best_elapsed_s, 10);
    assert.equal(group.avg_elapsed_speed_mps, 0.4);
    assert.equal(group.start_x, 0);
    assert.equal(group.start_y, 0);
    assert.equal(group.avg_moving_speed_mps, null);
    const reported = result.groups.find((g) => g.measurement_source === 'robot_reported');
    assert.equal(reported.avg_moving_speed_mps, 1);
    assert.equal(reported.successful_runs, 1);
    const observed = group.routes.find((r) => r.robot_ns === 'mbot1');
    assert.equal(observed.avg_moving_speed_mps, null);
    assert.equal(observed.successful_runs, 2);
  } finally { await t.close(); }
});

test('analytics APIs apply the mission owner/admin boundary and deleted mission checks', async () => {
  const t = await startTestApp();
  try {
    const own = await makeUser(t.db, 'owns');
    const other = await makeUser(t.db, 'other');
    const admin = await makeUser(t.db, 'admin', { role: 'admin', isOwner: true });
    const id = await saveMission(t.db, own.id, summary(analysis()));
    const a = await loggedIn(t.base, own);
    const b = await loggedIn(t.base, other);
    const ad = await loggedIn(t.base, admin);
    const guest = client(t.base);
    for (const suffix of ['', '/goals', '/routes', '/route-comparison']) {
      const path = `/api/v1/missions/${id}${suffix}`;
      assert.equal((await a.get(path)).status, 200);
      assert.equal((await b.get(path)).status, 403);
      assert.equal((await ad.get(path)).status, 200);
      assert.equal((await guest.get(path)).status, 401);
      assert.equal((await a.get(`/api/v1/missions/99999${suffix}`)).status, 404);
    }
    assert.equal((await a.get(`/api/v1/missions/${id}/goals`)).body.items.length, 2);
    assert.equal((await a.get(`/api/v1/missions/${id}/routes`)).body.runs.length, 7);
    assert.equal((await a.get(`/api/v1/missions/${id}/route-comparison`)).body.groups.length, 4);
    await a.del(`/api/v1/missions/${id}`);
    for (const suffix of ['/goals', '/routes', '/route-comparison']) {
      assert.equal((await a.get(`/api/v1/missions/${id}${suffix}`)).status, 404);
    }
  } finally { await t.close(); }
});

test('legacy missions save and load without fabricated analytics', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'legacy');
    const id = await saveMission(t.db, user.id, summary());
    const mission = await getMission(t.db, id);
    assert.deepEqual(mission.analysis.goals, []);
    assert.deepEqual(mission.analysis.routes, []);
    assert.deepEqual(mission.analysis.runs, []);
    assert.deepEqual(mission.analysis.phases, []);
    assert.equal(mission.analysis.expected_goal_count, 1);
    assert.equal(mission.analysis.current_phase, 'ENDED');
    assert.equal(mission.robots[0].assigned_goal_id, null);
    assert.deepEqual(compareRoutes(mission.analysis), { groups: [], incomparable_runs: [] });
  } finally { await t.close(); }
});

test('inconsistent analytics roll back the complete mission save', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'rollback');
    const bad = analysis(); bad.runs[0].route_key = 'missing';
    await assert.rejects(saveMission(t.db, user.id, summary(bad)), /unknown robot route/);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM missions').get().n, 0);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM mission_goals').get().n, 0);
  } finally { await t.close(); }
});

test('unknown goal and elapsed time stay incomparable or unknown rather than zero', () => {
  const result = compareRoutes({ routes: [{ id: 1, robot_ns: 'mbot1', start_node: 0, start_x: 0, start_y: 0, goal_id: 9 }], runs: [
    { id: 1, mission_id: 1, route_id: 1, robot_ns: 'mbot1', measurement_source: 'backend_observed', goal_id: null, result: 'reached', clock_type: 'wall', elapsed_s: 3, actual_distance_m: 1 },
    { id: 2, mission_id: 1, route_id: 1, robot_ns: 'mbot1', measurement_source: 'backend_observed', goal_id: 9, result: 'reached', clock_type: 'wall', elapsed_s: null, actual_distance_m: null },
  ] });
  assert.equal(result.incomparable_runs.length, 1);
  assert.equal(result.groups[0].avg_elapsed_s, null);
  assert.equal(result.groups[0].best_elapsed_s, null);
  assert.equal(result.groups[0].avg_elapsed_speed_mps, null);
  assert.equal(result.groups[0].avg_moving_speed_mps, null);
});


test('unknown origins and mismatched routes are incomparable; exact origins separate groups', () => {
  const route = (id, x, extra = {}) => ({ id, robot_ns: 'mbot1', start_node: 0, start_x: x, start_y: 0, goal_id: 9, ...extra });
  const run = (id, extra = {}) => ({ id, mission_id: 1, route_id: id, robot_ns: 'mbot1', goal_id: 9,
    result: 'reached', clock_type: 'wall', measurement_source: 'backend_observed', elapsed_s: 1, actual_distance_m: 1, ...extra });
  const result = compareRoutes({ routes: [route(1, 0), route(2, 0.000001), route(3, null),
    route(4, 0, { start_y: null }), route(5, 0), route(6, 0)],
  runs: [run(1), run(2), run(3), run(4), run(5, { robot_ns: 'mbot2' }), run(6, { goal_id: 10 })] });
  assert.deepEqual(result.groups.map((g) => g.start_x), [0, 0.000001]);
  assert.equal(result.incomparable_runs.length, 4);
});

test('different destination or unknown robot rolls back analytic persistence', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'wrong-destination');
    for (const [mutate, message] of [
      [(data) => { data.runs[0].goal_key = 'g2'; }, /destination differs/],
      [(data) => { data.runs[0].goal_key = 'missing'; }, /unknown goal/],
      [(data) => { data.runs[0].robot_ns = 'mbot2'; }, /unknown robot route/],
      [(data) => { data.routes[0].robot_ns = 'mbot9'; }, /unknown mission robot/],
    ]) {
      const data = analysis(); mutate(data);
      await assert.rejects(saveMission(t.db, user.id, summary(data)), message);
      assert.equal((await t.db.prepare('SELECT COUNT(*) AS n FROM missions').get()).n, 0);
    }
  } finally { await t.close(); }
});
