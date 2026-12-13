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

describe('Connect as a member', () => {
  it('still loads /sim/worlds', async () => {
    auth.current = { isTrial: false };
    api.mockResolvedValue({ items: ['Map1_Walled'] });
    show();
    await screen.findByText('ดูคำสั่งที่จะรัน');
    expect(api).toHaveBeenCalledWith('/sim/worlds', expect.anything());
  });
});
