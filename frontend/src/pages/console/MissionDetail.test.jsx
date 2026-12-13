import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RobotPrefsProvider } from '../../lib/robots.jsx';
import { MissionDetail } from './MissionDetail.jsx';

const auth = vi.hoisted(() => ({ current: null }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => auth.current }));
vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));
vi.mock('../../lib/toast.jsx', () => ({ useToast: () => vi.fn() }));
import { api } from '../../lib/api.js';

const mission = {
  id: 57, user_id: 'u1', user_name: 'nok', world: 'MapReal1', robot_count: 2, started_at: '2026-12-13T08:00:00.000Z',
  duration_s: 133, result: 'part', map_name: null, junction_count: 0, dead_end_count: 0, log: [],
  env: { end_reason: 'finished', sim_session: 1, attempt: 1 },
  map: { junctions: [], dead_ends: [], paths: { mbot1: [[0, 0], [1, 0]] }, robots: {}, goal: null },
  robots: [
    { robot_ns: 'mbot1', display_name: 'MBOT1', color: '#FF6B1A', reached_goal_at: '2026-12-13T08:01:25.100Z', distance_m: 6.42, goal_elapsed_s: 85.1 },
    { robot_ns: 'mbot2', display_name: 'MBOT2', color: '#1B9BD1', reached_goal_at: null, distance_m: 4.1, goal_elapsed_s: null },
  ],
};
const layout = {
  world: 'MapReal1', frame: 'world', bounds: { min_x: 0, min_y: 0, max_x: 2, max_y: 1 },
  lines: [{ x: 1, y: 0.5, w: 1, h: 0.03, yaw: 0 }], walls: [], starts: [], goals: [],
};
const show = () => render(
  <RobotPrefsProvider>
    <MemoryRouter initialEntries={['/console/missions/57']}>
      <Routes><Route path="/console/missions/:id" element={<MissionDetail />} /></Routes>
    </MemoryRouter>
  </RobotPrefsProvider>,
);

beforeEach(() => {
  localStorage.clear();
  api.mockReset();
  auth.current = { user: { id: 'u1' }, isTrial: false, can: () => true };
  api.mockImplementation(async (path) => {
    if (path === '/missions/57') return mission;
    if (path === '/sim/worlds/MapReal1/layout') return layout;
    return {};
  });
});

describe('MissionDetail goal times', () => {
  it('shows the total time and each robot arrival (or "did not reach")', async () => {
    show();
    expect(await screen.findByText('เวลารวม')).toBeTruthy();
    expect(screen.getByText('ถึงเป้าหมาย')).toBeTruthy();
    expect(screen.getByText('ถึงใน 01:25')).toBeTruthy();
    expect(screen.getByText('ไม่ถึงเป้าหมาย')).toBeTruthy();
    expect(screen.getByText('หุ่นถึงเป้าหมายครบ')).toBeTruthy();
  });
});

describe('MissionDetail layout switch', () => {
  it('is off by default and does not call the layout API', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('tab', { name: 'แผนที่' }));
    expect(screen.getByLabelText('แสดงผังเขาวงกตจริง').getAttribute('aria-pressed')).toBe('false');
    expect(api).not.toHaveBeenCalledWith('/sim/worlds/MapReal1/layout', expect.anything());
  });

  it('turns on: loads the layout of the mission world and warns it is the current file', async () => {
    const user = userEvent.setup();
    const { container } = show();
    await user.click(await screen.findByRole('tab', { name: 'แผนที่' }));
    await user.click(screen.getByLabelText('แสดงผังเขาวงกตจริง'));
    expect(await screen.findByText(/ผังมาจากไฟล์สนามปัจจุบัน/)).toBeTruthy();
    expect(container.querySelector('[data-testid="layout"]')).toBeTruthy();
    expect(localStorage.getItem('mbot2.mapLayout')).toBe('1');
  });

  it('says the layout is gone when the world file is missing', async () => {
    localStorage.setItem('mbot2.mapLayout', '1');
    api.mockImplementation(async (path) => {
      if (path === '/missions/57') return mission;
      throw new Error('ไม่พบสนามนี้');
    });
    show();
    fireEvent.click(await screen.findByRole('tab', { name: 'แผนที่' }));
    expect(await screen.findByText('ไม่มีผังของสนามนี้ในเครื่องนี้แล้ว')).toBeTruthy();
  });

  it('hides the switch without console.use', async () => {
    auth.current = { user: { id: 'u1' }, isTrial: false, can: () => false };
    show();
    fireEvent.click(await screen.findByRole('tab', { name: 'แผนที่' }));
    expect(screen.queryByLabelText('แสดงผังเขาวงกตจริง')).toBeNull();
  });
});
