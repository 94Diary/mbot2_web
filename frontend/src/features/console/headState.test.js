import { describe, expect, it } from 'vitest';
import { headButtons, headState } from './headState.js';

const sim = (state) => ({ state });
const mission = (phase, finished_at = null) => ({ phase, finished_at });

describe('headState', () => {
  it('maps sim and mission to the seven states', () => {
    expect(headState(sim('building'), mission('idle'))).toBe('preparing');
    expect(headState(sim('launching'), mission('recording'))).toBe('preparing');
    expect(headState(sim('running'), mission('recording'))).toBe('running');
    expect(headState(sim('running'), mission('recording', '2026-12-13T08:02:13.400Z'))).toBe('finished');
    expect(headState(sim('running'), mission('ended'))).toBe('finished');
    expect(headState(sim('running'), mission('idle'))).toBe('handled');
    expect(headState(sim('resetting'), mission('recording'))).toBe('resetting');
    expect(headState(sim('stopping'), mission('ended'))).toBe('stopping');
    expect(headState(sim('idle'), mission('ended'))).toBe('ended');
  });

  it('gives no buttons to a sim that is off with nothing to save (guest sample)', () => {
    const state = headState(sim('idle'), mission('recording'));
    expect(Object.values(headButtons(state)).every((v) => v === null)).toBe(true);
  });
});

describe('headButtons', () => {
  it('follows the spec table row by row', () => {
    expect(headButtons('preparing')).toEqual({ end: 'P1', save: null, discard: null, reset: null });
    expect(headButtons('running')).toEqual({ end: 'P1', save: null, discard: null, reset: 'P5' });
    expect(headButtons('finished')).toEqual({ end: 'P2', save: 'P3', discard: 'P4', reset: 'P5' });
    expect(headButtons('handled')).toEqual({ end: 'P1', save: null, discard: null, reset: 'P6' });
    expect(headButtons('resetting')).toEqual({ end: 'P1', save: null, discard: null, reset: null });
    expect(headButtons('stopping')).toEqual({ end: null, save: null, discard: null, reset: null });
    expect(headButtons('ended')).toEqual({ end: null, save: 'P3', discard: 'P4', reset: null });
  });

  it('greys out only the reset button when the robot code has no reset service', () => {
    expect(headButtons('running', { resetAvailable: false })).toEqual({ end: 'P1', save: null, discard: null, reset: null });
    expect(headButtons('finished', { resetAvailable: false })).toEqual({ end: 'P2', save: 'P3', discard: 'P4', reset: null });
    expect(headButtons('handled', { resetAvailable: false }).reset).toBeNull();
  });
});
