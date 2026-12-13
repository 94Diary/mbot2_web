import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TelemetryContext } from '../../lib/telemetry.jsx';
import { Connect } from './Connect.jsx';

const auth = vi.hoisted(() => ({ current: { isTrial: true } }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => auth.current }));
vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));
vi.mock('../../lib/toast.jsx', () => ({ useToast: () => vi.fn() }));
import { api } from '../../lib/api.js';

const telemetry = { connection: 'trial', sim: { state: 'idle', steps: {}, robots: 0 }, mission: { phase: 'idle' }, lines: [] };
const show = () => render(
  <TelemetryContext.Provider value={telemetry}>
    <MemoryRouter initialEntries={['/console/connect']}>
      <Routes>
        <Route path="/console/connect" element={<Connect />} />
        <Route path="/console/demo" element={<p>หน้าเดโม</p>} />
      </Routes>
    </MemoryRouter>
  </TelemetryContext.Provider>,
);

beforeEach(() => { api.mockReset(); auth.current = { isTrial: true }; });
afterEach(() => vi.useRealTimers());

describe('Connect as a guest', () => {
  it('never calls the API and opens the demo after 1.5s', async () => {
    vi.useFakeTimers();
    show();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(screen.getByRole('button', { name: 'รันซิม 2 ตัว' }));
    expect(screen.getByText('กำลังเปิดซิม…')).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1499); });
    expect(screen.queryByText('หน้าเดโม')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByText('หน้าเดโม')).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });

  it('leaving early cancels the timer', async () => {
    vi.useFakeTimers();
    const view = show();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(screen.getByRole('button', { name: 'รันซิม 2 ตัว' }));
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(api).not.toHaveBeenCalled();
  });

  it('shows fixed worlds and no command preview', async () => {
    show();
    expect(await screen.findByText(/Map1_Walled/)).toBeTruthy();
    expect(screen.queryByText('ดูคำสั่งที่จะรัน')).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });
});

const layoutOf = (world) => ({
  world, frame: 'world', bounds: { min_x: 0, min_y: 0, max_x: 2, max_y: 1 },
  lines: [{ x: 1, y: 0.5, w: 1, h: 0.03, yaw: 0 }], walls: [], starts: [], goals: [],
});

describe('Connect as a member', () => {
  it('still loads /sim/worlds', async () => {
    auth.current = { isTrial: false };
    api.mockImplementation(async (path) => (path === '/sim/worlds' ? { items: ['Map1_Walled'] } : layoutOf('Map1_Walled')));
    show();
    await screen.findByText('ดูคำสั่งที่จะรัน');
    expect(api).toHaveBeenCalledWith('/sim/worlds', expect.anything());
  });

  it('loads the preview of the chosen world and reloads when it changes', async () => {
    auth.current = { isTrial: false };
    api.mockImplementation(async (path) => (path === '/sim/worlds' ? { items: ['Map1_Walled', 'MapReal1'] } : layoutOf(decodeURIComponent(path.split('/')[3]))));
    show();
    expect(await screen.findByRole('img', { name: 'ตัวอย่างผังสนาม Map1_Walled' })).toBeTruthy();
    expect(api).toHaveBeenCalledWith('/sim/worlds/Map1_Walled/layout', expect.anything());
    fireEvent.change(screen.getByLabelText('สนามในซิม'), { target: { value: 'MapReal1' } });
    expect(await screen.findByRole('img', { name: 'ตัวอย่างผังสนาม MapReal1' })).toBeTruthy();
    expect(api).toHaveBeenCalledWith('/sim/worlds/MapReal1/layout', expect.anything());
  });

  it('keeps the run button usable when the layout fails', async () => {
    auth.current = { isTrial: false };
    api.mockImplementation(async (path) => {
      if (path === '/sim/worlds') return { items: ['Map1_Walled'] };
      throw new Error('ไม่พบสนามนี้');
    });
    show();
    expect(await screen.findByText('ดูตัวอย่างผังไม่ได้ · ยังรันซิมได้ตามปกติ')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'รันซิม 2 ตัว' }).disabled).toBe(false);
  });
});
