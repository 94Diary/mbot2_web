import { describe, expect, it } from 'vitest';
import { fmtDuration, fmtDateTime, trialLabel, END_REASON } from './format.js';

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
