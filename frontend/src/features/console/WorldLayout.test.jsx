import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LayoutShapes, LayoutSwitch, WorldPreview } from './WorldLayout.jsx';
import { useLayoutToggle, useWorldLayout } from './useWorldLayout.js';

vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));
import { api } from '../../lib/api.js';

const rect = (x, y, w = 0.3, h = 0.3) => ({ x, y, w, h, yaw: 0 });
const layout = (world = 'Map1', patch = {}) => ({
  world, frame: 'world', bounds: { min_x: -1.6, min_y: -1.2, max_x: 1.9, max_y: 1.2 },
  lines: [rect(0, 0, 0.025, 0.4)], walls: [rect(0.2, -0.6, 0.4, 0.02)], starts: [rect(-1.45, -0.8)], goals: [rect(1.75, 0.8)], ...patch,
});

beforeEach(() => { api.mockReset(); localStorage.clear(); });
afterEach(() => vi.restoreAllMocks());

describe('WorldPreview', () => {
  it('shows a skeleton, then one polygon per shape and the size', async () => {
    api.mockResolvedValue(layout());
    const { container } = render(<WorldPreview world="Map1" />);
    expect(container.querySelector('.skel')).toBeTruthy();
    expect(await screen.findByRole('img', { name: 'ตัวอย่างผังสนาม Map1' })).toBeTruthy();
    expect(container.querySelectorAll('polygon')).toHaveLength(4);
    expect(screen.getByText(/ขนาดราว 3.5 × 2.4 ม./)).toBeTruthy();
    expect(screen.getByText('จุดเริ่ม')).toBeTruthy();
    expect(screen.getByText('เป้าหมาย')).toBeTruthy();
    expect(api).toHaveBeenCalledWith('/sim/worlds/Map1/layout', expect.anything());
  });

  it('says so when the world has no drawable layout', async () => {
    api.mockResolvedValue(layout('Map1', { bounds: null, lines: [], walls: [], starts: [], goals: [] }));
    render(<WorldPreview world="Map1" />);
    expect(await screen.findByText('สนามนี้ไม่มีผังที่แสดงได้ · ยังรันซิมได้ตามปกติ')).toBeTruthy();
  });

  it('shows a retry notice on error and retries', async () => {
    api.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(layout());
    render(<WorldPreview world="Map1" />);
    expect(await screen.findByText('ดูตัวอย่างผังไม่ได้ · ยังรันซิมได้ตามปกติ')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(await screen.findByRole('img', { name: /ตัวอย่างผังสนาม/ })).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('never calls the API for a guest', () => {
    render(<WorldPreview world="Map1" trial />);
    expect(screen.getByText('เข้าสู่ระบบเพื่อดูผังสนามจริง')).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it('encodes the world name in the path', async () => {
    api.mockResolvedValue(layout('A B'));
    render(<WorldPreview world="A B" />);
    await screen.findByRole('img');
    expect(api).toHaveBeenCalledWith('/sim/worlds/A%20B/layout', expect.anything());
  });
});

describe('LayoutShapes', () => {
  it('rotates a rectangle around its centre', () => {
    const { container } = render(
      <svg><LayoutShapes layout={{ lines: [{ x: 0, y: 0, w: 1, h: 0.2, yaw: Math.PI / 2 }] }} x={(v) => v * 100} y={(v) => -v * 100} /></svg>,
    );
    const ys = container.querySelector('polygon').getAttribute('points').split(' ').map((p) => Number(p.split(',')[1]));
    expect(Math.max(...ys)).toBeCloseTo(50, 3);
    expect(Math.min(...ys)).toBeCloseTo(-50, 3);
  });

  it('is fainter on the map', () => {
    const draw = (faint) => render(<svg><LayoutShapes layout={{ lines: [rect(0, 0)] }} x={(v) => v} y={(v) => v} faint={faint} /></svg>)
      .container.querySelector('polygon').getAttribute('opacity');
    expect(Number(draw(true))).toBeLessThan(Number(draw(false)));
  });
});

describe('useLayoutToggle', () => {
  it('starts off, remembers the choice, and survives a blocked localStorage', () => {
    const first = renderHook(() => useLayoutToggle());
    expect(first.result.current[0]).toBe(false);
    act(() => first.result.current[1](true));
    expect(localStorage.getItem('mbot2.mapLayout')).toBe('1');
    first.unmount();
    expect(renderHook(() => useLayoutToggle()).result.current[0]).toBe(true);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const blocked = renderHook(() => useLayoutToggle());
    expect(blocked.result.current[0]).toBe(false);
    act(() => blocked.result.current[1](true));
    expect(blocked.result.current[0]).toBe(true);
  });
});

describe('useWorldLayout', () => {
  it('stays idle when disabled and drops the old world while the new one loads', async () => {
    api.mockImplementation(async (path) => layout(path.includes('Map2') ? 'Map2' : 'Map1'));
    const { result, rerender } = renderHook(({ world, on }) => useWorldLayout(world, on), { initialProps: { world: 'Map1', on: false } });
    expect(api).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    rerender({ world: 'Map1', on: true });
    await waitFor(() => expect(result.current.data?.world).toBe('Map1'));
    rerender({ world: 'Map2', on: true });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.data?.world).toBe('Map2'));
  });
});

describe('LayoutSwitch', () => {
  it('shows loading, error and note hints only while on', () => {
    const view = (props) => render(<LayoutSwitch onChange={() => {}} note="หมายเหตุ" {...props} />);
    view({ on: false, state: { loading: true, data: null, error: null } });
    expect(screen.queryByText('กำลังโหลดผัง…')).toBeNull();
    view({ on: true, state: { loading: true, data: null, error: null } });
    expect(screen.getByText('กำลังโหลดผัง…')).toBeTruthy();
    view({ on: true, state: { loading: false, data: null, error: new Error('x') } });
    expect(screen.getByText('โหลดผังไม่ได้')).toBeTruthy();
    view({ on: true, state: { loading: false, data: layout(), error: null } });
    expect(screen.getByText('หมายเหตุ')).toBeTruthy();
  });
});
