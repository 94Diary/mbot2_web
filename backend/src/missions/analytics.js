import { GOAL_STATES } from './mapModel.js';

const GOAL_MATCH_M = 0.25;
const CONTACT_GAP_MS = 3000;
const MAX_STEP_M = 0.5;
const finitePose = (pose) => pose && Number.isFinite(pose.x) && Number.isFinite(pose.y);
const iso = (time) => new Date(time).toISOString();
const nonnegative = (value) => Number.isFinite(value) && value >= 0 ? value : null;
const object = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/** Measurements observed by the backend wall clock, independent of the simulator clock. */
export class MissionAnalytics {
  constructor({ now = () => Date.now(), expectedRobotCount = 1 } = {}) {
    this.now = now;
    this.expectedRobotCount = Number.isInteger(expectedRobotCount) && expectedRobotCount >= 1 ? expectedRobotCount : 1;
    this.data = {
      expected_goal_count: 1, current_phase: 'EXPLORING', exploration_completed_at: null,
      all_goals_found_at: null, goals: [], routes: [], runs: [], phases: [],
    };
    this.active = new Map();
    this.latestPlans = new Map();
    this.robotPhases = new Map();
    this.robotStates = new Map();
    this.ended = false;
    this.data.phases.push({ robot_ns: null, phase: 'EXPLORING', at: iso(this.now()), reason: 'mission_started' });
  }

  setPhase(robot, phase, at, reason) {
    const before = robot === null ? this.data.current_phase : this.robotPhases.get(robot);
    if (before === phase) return;
    if (robot === null) this.data.current_phase = phase;
    else this.robotPhases.set(robot, phase);
    this.data.phases.push({ robot_ns: robot, phase, at: iso(at), reason });
  }

  observeGoals(team, at) {
    if (Number.isInteger(team.goal_count) && team.goal_count >= 1) this.data.expected_goal_count = team.goal_count;
    const candidates = [...(Array.isArray(team.goals) ? team.goals : []), team.goal,
      ...(Array.isArray(team.junctions) ? team.junctions.filter((node) => node?.kind === 'GOAL') : [])];
    for (const goal of candidates) {
      if (!finitePose(goal)) continue;
      const before = this.data.goals.find((known) => Math.hypot(known.x - goal.x, known.y - goal.y) <= GOAL_MATCH_M);
      if (before) {
        before.found_by ??= goal.robot ?? goal.found_by ?? null;
        continue;
      }
      this.data.goals.push({ goal_key: `goal-${this.data.goals.length + 1}`, x: goal.x, y: goal.y,
        found_by: goal.robot ?? goal.found_by ?? null, found_at: iso(at) });
    }
    if (this.data.goals.length >= this.data.expected_goal_count) this.data.all_goals_found_at ??= iso(at);
    else this.data.all_goals_found_at = null;
    // Finding the requested goals does not prove that exploration has completed.
    if (team.exploration_complete === true) this.data.exploration_completed_at ??= iso(at);
  }

  targetFor(steps, junctions) {
    const last = steps.at(-1);
    if (!last || last.node == null || last.exit_dir == null) return null;
    const node = junctions.find((candidate) => candidate?.id === last.node);
    const targetId = node?.branches?.[last.exit_dir]?.leads_to?.node;
    if (targetId == null) return null;
    const target = junctions.find((candidate) => candidate?.id === targetId && candidate.kind === 'GOAL');
    if (!finitePose(target)) return null;
    return this.data.goals.find((goal) => Math.hypot(goal.x - target.x, goal.y - target.y) <= GOAL_MATCH_M)?.goal_key ?? null;
  }

  finish(robot, result, at) {
    const active = this.active.get(robot);
    if (!active) return;
    active.run.ended_at = iso(at);
    active.run.elapsed_s = Math.max(0, (at - active.started) / 1000);
    active.run.result = result;
    this.active.delete(robot);
  }

  sample(robot, pose, at) {
    const active = this.active.get(robot);
    if (!active) return;
    if (at - active.lastContact >= CONTACT_GAP_MS) {
      active.run.actual_distance_m = null;
      this.finish(robot, 'lost_contact', at);
      this.setPhase(robot, 'ENDED', at, 'lost_contact');
      return;
    }
    if (!finitePose(pose)) {
      active.previous = null;
      active.run.actual_distance_m = null;
      return;
    }
    active.lastContact = at;
    if (active.previous) {
      const distance = Math.hypot(pose.x - active.previous.x, pose.y - active.previous.y);
      if (distance > MAX_STEP_M) active.run.actual_distance_m = null;
      else if (active.run.actual_distance_m !== null) active.run.actual_distance_m += distance;
    }
    // Teleports and malformed samples reset the baseline instead of joining unrelated segments.
    active.previous = { x: pose.x, y: pose.y };
  }

  observe(team, _paths) {
    if (this.ended) return;
    const at = this.now();
    team = object(team);
    this.observeGoals(team, at);
    const robots = object(team.robots);
    const plans = object(team.goal_plans);
    const junctions = Array.isArray(team.junctions) ? team.junctions : [];
    for (const robot of this.active.keys()) this.sample(robot, robots[robot], at);
    for (const [robot, pose] of Object.entries(robots)) {
      if (pose && typeof pose.state === 'string') this.robotStates.set(robot, pose.state);
    }
    for (const [robot, input] of Object.entries(plans)) {
      const plan = object(input);
      if (plan.phase !== 'ROUTE') {
        if (plan.phase === 'EXPLORE') {
          this.finish(robot, 'replanned', at);
          this.latestPlans.delete(robot);
          this.setPhase(robot, 'EXPLORING', at, plan.reason ?? 'exploring');
        }
        continue;
      }
      const steps = Array.isArray(plan.route) ? plan.route : [];
      const revision = plan.graph_revision ?? plan.revision ?? team.routing_revision ?? team.graph_revision ?? null;
      // Team graph revisions can change as unrelated branches are explored. Record the initial
      // graph snapshot revision, but split runs only when this robot's plan identity changes.
      const identity = JSON.stringify([plan.plan_id ?? null, plan.graph_revision ?? plan.revision ?? null]);
      let route = this.latestPlans.get(robot)?.route;
      if (this.latestPlans.get(robot)?.identity !== identity) {
        this.finish(robot, 'replanned', at);
        const routeKey = `${robot}:route-${this.data.routes.length + 1}`;
        route = { route_key: routeKey, robot_ns: robot, goal_key: this.targetFor(steps, junctions),
          start_node: steps[0]?.node ?? null, graph_revision: revision, plan_id: plan.plan_id ?? null,
          start_x: finitePose(robots[robot]) ? robots[robot].x : null,
          start_y: finitePose(robots[robot]) ? robots[robot].y : null,
          nodes: structuredClone(steps), planned_distance_m: nonnegative(plan.distance),
          estimated_duration_s: nonnegative(plan.estimated_duration_s) };
        const run = { route_key: routeKey, robot_ns: robot, goal_key: route.goal_key, started_at: iso(at),
          ended_at: null, elapsed_s: 0, actual_distance_m: finitePose(robots[robot]) ? 0 : null,
          moving_s: null, waiting_s: null,
          result: null, clock_type: 'wall', measurement_source: 'backend_observed' };
        this.data.routes.push(route);
        this.data.runs.push(run);
        this.latestPlans.set(robot, { identity, route });
        this.active.set(robot, { run, started: at, lastContact: at,
          previous: finitePose(robots[robot]) ? { x: robots[robot].x, y: robots[robot].y } : null });
        this.setPhase(robot, 'ROUTING', at, plan.reason ?? 'route_observed');
      } else if (route.goal_key === null) {
        route.goal_key = this.targetFor(steps, junctions);
        const run = this.data.runs.find((candidate) => candidate.route_key === route.route_key);
        if (run) run.goal_key = route.goal_key;
      }
    }
    for (const [robot, pose] of Object.entries(robots)) {
      if (GOAL_STATES.has(pose?.state)) {
        this.finish(robot, 'reached', at);
        this.setPhase(robot, 'COMPLETED', at, 'goal_reached');
      }
    }
    const knownRobots = [...new Set([...this.robotStates.keys(), ...this.latestPlans.keys()])];
    const completed = this.data.all_goals_found_at !== null && knownRobots.length >= this.expectedRobotCount && knownRobots.every((robot) =>
      Object.hasOwn(robots, robot) && GOAL_STATES.has(robots[robot]?.state));
    const routing = [...this.robotPhases.values()].includes('ROUTING');
    this.setPhase(null, completed ? 'COMPLETED' : routing ? 'ROUTING' : 'EXPLORING', at,
      completed ? 'all_observed_robots_reached' : routing ? 'route_observed' : 'exploring');
  }

  end() {
    if (this.ended) return;
    const at = this.now();
    for (const robot of this.active.keys()) {
      const lost = at - this.active.get(robot).lastContact >= CONTACT_GAP_MS;
      if (lost) this.active.get(robot).run.actual_distance_m = null;
      this.finish(robot, lost ? 'lost_contact' : 'stopped', at);
      this.setPhase(robot, 'ENDED', at, lost ? 'lost_contact' : 'mission_ended');
    }
    if (this.data.current_phase !== 'COMPLETED') this.setPhase(null, 'ENDED', at, 'mission_ended');
    this.ended = true;
  }

  snapshot() {
    const snapshot = structuredClone(this.data);
    const at = this.now();
    for (const run of snapshot.runs) {
      if (run.ended_at === null) run.elapsed_s = Math.max(0, (at - Date.parse(run.started_at)) / 1000);
    }
    return snapshot;
  }
}
