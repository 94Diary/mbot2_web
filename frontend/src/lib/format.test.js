import { describe, expect, it } from 'vitest';
import { fmtDuration, fmtDateTime } from './format.js';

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
