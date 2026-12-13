import { describe, expect, it } from 'vitest';
import { trialSample } from './trialSample.js';

describe('trialSample', () => {
  it('matches the live snapshot shape', () => {
    const s = trialSample(1e12);
    expect(Object.keys(s.map).sort()).toEqual(['all_goals_found', 'corners', 'dead_ends', 'frame', 'goal', 'goal_count', 'goals', 'junctions', 'open_stubs', 'paths', 'robots', 'start', 'version']);
    expect(Object.keys(s.map.robots)).toEqual(['mbot1', 'mbot2', 'mbot3']);
    for (const r of Object.values(s.map.robots)) for (const k of ['x', 'y', 'heading', 'state']) expect(r).toHaveProperty(k);
    expect(s.sim.state).toBe('idle');
    expect(s.mission.phase).toBe('recording');
    expect(s.mission.robot_count).toBe(3);
    expect(s.map.goal).toBeNull();
  });
  it('stays still and has no randomness', () => {
    expect(trialSample(1e12)).toEqual(trialSample(1e12));
  });
  it('has a few Thai log lines', () => {
    const { logs } = trialSample(1e12);
    expect(logs.length).toBeGreaterThanOrEqual(6);
    expect(logs.length).toBeLessThanOrEqual(8);
    for (const l of logs) {
      expect(l.id).toBeDefined();
      expect(Number.isNaN(Date.parse(l.at))).toBe(false);
      expect(l.ns).toBeTruthy();
      expect(['info', 'ok', 'warn']).toContain(l.level);
      expect(l.msg).toMatch(/[ก-๙]/);
    }
  });
  it('half-explored maze', () => {
    const { map } = trialSample(1e12);
    const pts = Object.values(map.paths).flat();
    expect(pts.length).toBeGreaterThanOrEqual(20);
    expect(pts.length).toBeLessThanOrEqual(30);
    expect(map.junctions.length).toBeGreaterThanOrEqual(4);
    expect(map.junctions.length).toBeLessThanOrEqual(6);
    expect(map.dead_ends.length).toBeGreaterThanOrEqual(2);
    expect(map.dead_ends.length).toBeLessThanOrEqual(3);
    const all = [...pts, ...map.junctions.map((j) => j.at), ...map.dead_ends.map((d) => d.at)];
    for (const v of all.flat()) { expect(v % 0.5).toBe(0); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(3); }
  });
});
