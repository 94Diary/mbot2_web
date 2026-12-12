import { describe, expect, it } from 'vitest';
import { passwordScore } from './passwordScore.js';

describe('passwordScore', () => {
  it('is 0 when empty or not a string', () => {
    expect(passwordScore('')).toBe(0);
    expect(passwordScore(undefined)).toBe(0);
  });

  it('is 1 when shorter than 8 or easy to guess', () => {
    expect(passwordScore('Ab1!')).toBe(1);
    expect(passwordScore('aaaaaaaaaa')).toBe(1);
    expect(passwordScore('12345678')).toBe(1);
    expect(passwordScore('password1')).toBe(1);
  });

  it('rises with length and variety', () => {
    expect(passwordScore('mazerunner')).toBe(2);
    expect(passwordScore('Maze-run8')).toBe(3);
    expect(passwordScore('mazerunner12')).toBe(3);
    expect(passwordScore('Maze-runner-88')).toBe(4);
    expect(passwordScore('mazerunnerteamgo2')).toBe(4);
  });

  it('counts length in UTF-16 units like the backend', () => {
    expect(passwordScore('หุ่นยนต์สำรวจ')).toBe(2);
    expect(passwordScore('\u{1F916}\u{1F916}\u{1F916}\u{1F916}')).toBeGreaterThan(1); // 8 units
    expect(passwordScore('\u{1F916}\u{1F916}\u{1F916}')).toBe(1); // 6 units
  });
});
