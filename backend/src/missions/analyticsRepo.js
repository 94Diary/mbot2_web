/** Persist recorder analytics inside saveMission's transaction. */
export async function saveAnalysis(db, missionId, analysis) {
  if (!analysis) return;
  await db.prepare(`UPDATE missions SET expected_goal_count = ?, current_phase = ?,
    exploration_completed_at = ?, all_goals_found_at = ? WHERE id = ?`).run(
    analysis.expected_goal_count ?? 1, analysis.current_phase ?? 'ENDED',
    analysis.exploration_completed_at ?? null, analysis.all_goals_found_at ?? null, missionId,
  );
  const goalIds = new Map();
  for (const goal of analysis.goals ?? []) {
    const { lastInsertRowid } = await db.prepare(`INSERT INTO mission_goals
      (mission_id, goal_key, x, y, found_by, found_at) VALUES (?, ?, ?, ?, ?, ?)`).run(
      missionId, goal.goal_key, goal.x, goal.y, goal.found_by ?? null, goal.found_at ?? null,
    );
    goalIds.set(goal.goal_key, Number(lastInsertRowid));
  }
  const goalId = (key) => {
    if (key == null) return null;
    if (!goalIds.has(key)) throw new Error('Analytics references an unknown goal');
    return goalIds.get(key);
  };
  const routeIds = new Map();
  const robots = new Set((await db.prepare('SELECT robot_ns FROM mission_robots WHERE mission_id = ?').all(missionId))
    .map((robot) => robot.robot_ns));
  const routeKey = (route) => JSON.stringify([route.robot_ns, route.route_key]);
  for (const route of analysis.routes ?? []) {
    if (!robots.has(route.robot_ns)) throw new Error('Analytics references an unknown mission robot');
    const { lastInsertRowid } = await db.prepare(`INSERT INTO mission_routes
      (mission_id, route_key, robot_ns, goal_id, start_node, start_x, start_y, graph_revision, plan_id, nodes,
       planned_distance_m, estimated_duration_s) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      missionId, route.route_key, route.robot_ns, goalId(route.goal_key), route.start_node ?? null,
      route.start_x ?? null, route.start_y ?? null,
      route.graph_revision ?? null, route.plan_id ?? null, JSON.stringify(route.nodes ?? []),
      route.planned_distance_m ?? null, route.estimated_duration_s ?? null,
    );
    routeIds.set(routeKey(route), { id: Number(lastInsertRowid), goal_key: route.goal_key });
  }
  const latest = new Map();
  // Recorder order is normally chronological; sorting also handles robot-reported runs arriving late.
  const runs = [...(analysis.runs ?? [])].sort((a, b) =>
    String(a.ended_at ?? a.started_at ?? '').localeCompare(String(b.ended_at ?? b.started_at ?? '')));
  for (const run of runs) {
    const route = routeIds.get(routeKey(run));
    if (route == null) throw new Error('Analytics references an unknown robot route');
    const target = goalId(run.goal_key);
    if (route.goal_key != null && run.goal_key != null && route.goal_key !== run.goal_key) {
      throw new Error('Analytics run destination differs from its route goal');
    }
    await db.prepare(`INSERT INTO route_runs
      (mission_id, route_id, robot_ns, goal_id, started_at, ended_at, elapsed_s, actual_distance_m,
       moving_s, waiting_s, result, clock_type, measurement_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      missionId, route.id, run.robot_ns, target, run.started_at, run.ended_at ?? null,
      run.elapsed_s ?? null, run.actual_distance_m ?? null, run.moving_s ?? null, run.waiting_s ?? null,
      run.result, run.clock_type, run.measurement_source,
    );
    if (target != null) {
      const state = latest.get(run.robot_ns) ?? { assigned: null, reached: null };
      state.assigned = target;
      if (run.result === 'reached') state.reached = target;
      latest.set(run.robot_ns, state);
    }
  }
  for (const [robot, state] of latest) {
    await db.prepare(`UPDATE mission_robots SET assigned_goal_id = ?, reached_goal_id = ?
      WHERE mission_id = ? AND robot_ns = ?`).run(state.assigned, state.reached, missionId, robot);
  }
  for (const event of analysis.phases ?? []) {
    await db.prepare(`INSERT INTO mission_phase_events (mission_id, robot_ns, phase, at, reason)
      VALUES (?, ?, ?, ?, ?)`).run(missionId, event.robot_ns ?? null, event.phase, event.at, event.reason ?? null);
  }
}

/** This helper never calls getMission, so detail loading does not recurse. */
export async function loadAnalysis(db, missionId, mission = null) {
  const summary = mission ?? await db.prepare(`SELECT expected_goal_count, current_phase,
    exploration_completed_at, all_goals_found_at FROM missions WHERE id = ?`).get(missionId);
  if (!summary) return null;
  const goals = await db.prepare('SELECT * FROM mission_goals WHERE mission_id = ? ORDER BY id').all(missionId);
  const routes = (await db.prepare(`SELECT r.*, g.goal_key FROM mission_routes r
    LEFT JOIN mission_goals g ON g.id = r.goal_id WHERE r.mission_id = ? ORDER BY r.id`).all(missionId))
    .map((route) => ({ ...route, nodes: JSON.parse(route.nodes) }));
  const runs = await db.prepare(`SELECT r.*, g.goal_key FROM route_runs r
    LEFT JOIN mission_goals g ON g.id = r.goal_id WHERE r.mission_id = ? ORDER BY r.id`).all(missionId);
  const phases = await db.prepare('SELECT * FROM mission_phase_events WHERE mission_id = ? ORDER BY id').all(missionId);
  return {
    expected_goal_count: summary.expected_goal_count, current_phase: summary.current_phase,
    exploration_completed_at: summary.exploration_completed_at, all_goals_found_at: summary.all_goals_found_at,
    goals, routes, runs, phases,
  };
}

const known = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const average = (values) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;

function aggregate(runs) {
  const elapsed = runs.map((r) => r.elapsed_s).filter(known);
  const speed = (time) => runs.filter((r) => known(r.actual_distance_m) && known(r[time]) && r[time] > 0)
    .map((r) => r.actual_distance_m / r[time]).filter(Number.isFinite);
  return {
    successful_runs: runs.length,
    avg_elapsed_s: average(elapsed), best_elapsed_s: elapsed.length ? Math.min(...elapsed) : null,
    avg_elapsed_speed_mps: average(speed('elapsed_s')),
    avg_moving_speed_mps: average(speed('moving_s')),
  };
}

/** Compare successful runs only with the same observed origin, destination, clock and provenance. */
export function compareRoutes(analysis) {
  const routes = new Map(analysis.routes.map((route) => [route.id, route]));
  const grouped = new Map();
  const incomparable = [];
  for (const run of analysis.runs) {
    if (run.result !== 'reached') continue;
    const route = routes.get(run.route_id);
    const goal = run.goal_id;
    if (!route || route.start_node == null || !Number.isFinite(route.start_x) || !Number.isFinite(route.start_y) ||
        goal == null || !['wall', 'sim'].includes(run.clock_type) ||
        !['backend_observed', 'robot_reported'].includes(run.measurement_source)) {
      incomparable.push({ ...run, comparable: false, reason: 'unknown_origin_goal_clock_or_source' });
      continue;
    }
    if (route.robot_ns !== run.robot_ns || (route.goal_id != null && route.goal_id !== goal)) {
      incomparable.push({ ...run, comparable: false, reason: 'route_robot_or_goal_mismatch' });
      continue;
    }
    const key = JSON.stringify([run.mission_id, route.start_node, route.start_x, route.start_y,
      goal, run.clock_type, run.measurement_source]);
    const group = grouped.get(key) ?? {
      mission_id: run.mission_id, start_node: route.start_node, start_x: route.start_x, start_y: route.start_y,
      goal_id: goal, clock_type: run.clock_type, measurement_source: run.measurement_source, runs: [],
    };
    group.runs.push(run);
    grouped.set(key, group);
  }
  return {
    groups: [...grouped.values()].map(({ runs, ...group }) => ({
      ...group, comparable: true, ...aggregate(runs),
      routes: [...new Set(runs.map((r) => r.route_id))].map((id) => ({
        ...routes.get(id), ...aggregate(runs.filter((r) => r.route_id === id)),
      })),
    })),
    incomparable_runs: incomparable,
  };
}
