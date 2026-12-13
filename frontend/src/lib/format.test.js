import { describe, expect, it } from 'vitest';
import { fmtDuration, fmtDateTime, trialLabel, END_REASON, resultInfo, fmtDelta, goalTimeLabel } from './format.js';

describe('fmtDuration', () => {
  it('formats seconds as mm:ss', () => {
    expect(fmtDuration(0)).toBe('00:00');
    expect(fmtDuration(65)).toBe('01:05');
    expect(fmtDuration(59.6)).toBe('01:00');
  });

  it('never shows a negative duration', () => {
    expect(fmtDuration(-5)).toBe('00:00');
  });

  it('shows a dash for missing values', () => {
    expect(fmtDuration(undefined)).toBe('—');
    expect(fmtDuration(NaN)).toBe('—');
  });
});

describe('fmtDateTime', () => {
  it('shows a dash when there is no timestamp', () => {
    expect(fmtDateTime(null)).toBe('—');
  });
});

describe('trialLabel', () => {
  it('shows trial and attempt', () => expect(trialLabel(3, 2)).toBe('ทดลองครั้งที่ 3 · รอบที่ 2'));
  it('omits attempt when null', () => expect(trialLabel(3, null)).toBe('ทดลองครั้งที่ 3'));
  it('returns null without a trial', () => {
    expect(trialLabel(null, 2)).toBeNull();
    expect(trialLabel(undefined, undefined)).toBeNull();
  });
  it('names the reset end reason', () => expect(END_REASON.reset).toBe('กดรีเซ็ต'));
});

describe('resultInfo', () => {
  it('knows results and falls back for unknown ones', () => {
    expect(resultInfo('ok').label).toBe('ครบ');
    expect(resultInfo('weird')).toEqual({ label: 'weird', tone: 'gray', color: 'var(--ink-3)' });
    expect(resultInfo(null).label).toBe('ไม่ทราบ');
  });
});

describe('fmtDelta', () => {
  it('follows the spec rules', () => {
    expect(fmtDelta(5, null)).toBeNull();
    expect(fmtDelta(0, 0)).toBe('เท่าเดิม');
    expect(fmtDelta(3, 0)).toBe('ใหม่ (ช่วงก่อนไม่มี)');
    expect(fmtDelta(120, 100)).toBe('▲ 20% จากช่วงก่อน');
    expect(fmtDelta(85, 100)).toBe('▼ 15% จากช่วงก่อน');
    expect(fmtDelta(100, 100)).toBe('เท่าเดิม');
  });
});

describe('fmtDelta with a custom comparison name', () => {
  it('names the previous window', () => {
    expect(fmtDelta(12, 10, 'เดือนก่อน')).toBe('▲ 20% จากเดือนก่อน');
    expect(fmtDelta(3, 0, 'เดือนก่อน')).toBe('ใหม่ (เดือนก่อนไม่มี)');
    expect(fmtDelta(12, 10)).toBe('▲ 20% จากช่วงก่อน');
  });
});

describe('goalTimeLabel', () => {
  it('labels the time a robot reached the goal', () => {
    expect(goalTimeLabel(85.1)).toBe('ถึงใน 01:25');
    expect(goalTimeLabel(null)).toBeNull();
    expect(goalTimeLabel(undefined)).toBeNull();
    expect(END_REASON.finished).toBe('หุ่นถึงเป้าหมายครบ');
  });
});
