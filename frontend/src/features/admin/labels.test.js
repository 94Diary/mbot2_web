import { describe, expect, it } from 'vitest';
import { SIM_STEPS, bucketLabel, stepPct, windowLabel } from './labels.js';

describe('labels', () => {
  it('names chart buckets in Thai Buddhist years', () => {
    expect(bucketLabel('day', '2026-12-06')).toBe('6 ธ.ค. 2569');
    expect(bucketLabel('month', '2026-12')).toBe('ธันวาคม 2569');
    expect(bucketLabel('year', '2026')).toBe('ปี 2569');
  });
  it('names chart windows', () => {
    expect(windowLabel('day', '2026-12')).toBe('ธันวาคม 2569');
    expect(windowLabel('month', '2026')).toBe('ปี 2569');
    expect(windowLabel('year')).toBe('ทุกปี');
  });
  it('has four steps in order', () => {
    expect(SIM_STEPS.map((s) => s.key)).toEqual(['build', 'start', 'save', 'goal']);
    expect(SIM_STEPS.map((s) => s.title)).toEqual(['เตรียมโค้ดหุ่น', 'เปิดซิม', 'บันทึกผล', 'หุ่นถึงเป้าครบ']);
  });
  it('computes follow-on percentages capped at 100, null when nothing to divide', () => {
    const steps = (start, save, goal) => [{ key: 'start', people: start }, { key: 'save', people: save }, { key: 'goal', people: goal }];
    expect(stepPct(steps(18, 15, 11))).toEqual({ save: 83, goal: 73 });
    expect(stepPct(steps(2, 5, 9))).toEqual({ save: 100, goal: 100 });
    expect(stepPct(steps(0, 0, 0))).toEqual({ save: null, goal: null });
  });
});
