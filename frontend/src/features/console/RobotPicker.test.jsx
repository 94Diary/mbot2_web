import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RobotPrefsProvider } from '../../lib/robots.jsx';
import { RobotPicker } from './RobotPicker.jsx';

const auth = vi.hoisted(() => ({ value: { user: null, can: () => false } }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => auth.value }));
vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));

const robots = [
  { ns: 'mbot1', state: 'GOAL_REACHED', goal: true, goal_s: 85.1 },
  { ns: 'mbot2', state: 'FOLLOW', goal: false, goal_s: null },
];
const show = (phase) => render(
  <RobotPrefsProvider><RobotPicker robots={robots} value="all" onChange={() => {}} counts={{ all: 3 }} phase={phase} /></RobotPrefsProvider>,
);

describe('RobotPicker goal times', () => {
  it('while recording: time for the one that arrived, "not yet" for the other, and the count', () => {
    show('recording');
    expect(screen.getByText('ถึงใน 01:25')).toBeTruthy();
    expect(screen.getByText('ยังไม่ถึง')).toBeTruthy();
    expect(screen.getByText('ถึงเป้าหมาย 1/2 ตัว')).toBeTruthy();
  });

  it('once ended: the one that never arrived says so', () => {
    show('ended');
    expect(screen.getByText('ไม่ถึงเป้าหมาย')).toBeTruthy();
    expect(screen.queryByText('ยังไม่ถึง')).toBeNull();
    expect(screen.getByText('ถึงใน 01:25')).toBeTruthy();
  });

  it('idle: none of the three lines', () => {
    show('idle');
    for (const text of ['ถึงใน 01:25', 'ยังไม่ถึง', 'ไม่ถึงเป้าหมาย', 'ถึงเป้าหมาย 1/2 ตัว']) expect(screen.queryByText(text)).toBeNull();
  });
});
