import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RobotPrefsProvider } from '../../lib/robots.jsx';
import { MazeMap } from './MazeMap.jsx';

const auth = vi.hoisted(() => ({ value: { user: null, can: () => false } }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => auth.value }));
vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));

const layout = {
  world: 'Map1', frame: 'world', bounds: { min_x: -1, min_y: -1, max_x: 1, max_y: 1 },
  lines: [{ x: 0, y: 0, w: 1, h: 0.03, yaw: 0 }], walls: [], starts: [], goals: [],
};
const map = { junctions: [], dead_ends: [], paths: { mbot1: [[0, 0], [0.5, 0], [0.5, 0.5]] }, robots: {}, goal: null };
const show = (props) => render(<RobotPrefsProvider><MazeMap {...props} /></RobotPrefsProvider>);

describe('MazeMap layout', () => {
  it('draws nothing extra without a layout', () => {
    const { container } = show({ map });
    expect(container.querySelector('[data-testid="layout"]')).toBeNull();
  });

  it('draws the layout before (under) the robot paths', () => {
    const { container } = show({ map, layout });
    const group = container.querySelector('[data-testid="layout"]');
    const line = container.querySelector('polyline');
    expect(group).toBeTruthy();
    expect(group.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the layout alone, without the empty-map message', () => {
    const empty = { junctions: [], dead_ends: [], paths: {}, robots: {}, goal: null };
    const { container } = show({ map: empty, layout });
    expect(container.querySelector('[data-testid="layout"]')).toBeTruthy();
    expect(screen.queryByText(/ยังไม่มีข้อมูลแผนที่/)).toBeNull();
  });

  it('still shows the empty message with neither map nor layout', () => {
    show({ map: { junctions: [], dead_ends: [], paths: {}, robots: {}, goal: null } });
    expect(screen.getByText(/ยังไม่มีข้อมูลแผนที่/)).toBeTruthy();
  });
});
