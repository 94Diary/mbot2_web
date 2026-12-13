import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleTour } from './ConsoleTour.jsx';
import { TOUR_STEPS } from './consoleTour.js';

const mocks = vi.hoisted(() => ({ auth: null, sim: { state: 'idle' } }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../lib/telemetry.jsx', () => ({ SIM_ACTIVE: new Set(['building', 'launching', 'running', 'resetting', 'stopping']), useTelemetry: () => ({ sim: mocks.sim, connection: 'connected' }) }));

function Where() { return <output data-testid="path">{useLocation().pathname}</output>; }
function Targets() {
  return <>{TOUR_STEPS.map((s) => <i key={s.target} data-tour={s.target} />)}</>;
}
const show = (path = '/console/connect') => render(
  <MemoryRouter initialEntries={[path]}><ConsoleTour /><Targets /><Where /></MemoryRouter>,
);
const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  mocks.sim = { state: 'idle' };
  mocks.auth = { user: { id: 'u1', tour_done_at: null }, isTrial: false, markTourDone: vi.fn().mockResolvedValue({}) };
});
afterEach(() => vi.useRealTimers());

describe('ConsoleTour', () => {
  it('asks a member who has not seen the tour', () => {
    show();
    expect(screen.getByText('ให้พาดูคอนโซลไหม')).toBeTruthy();
  });
  it('skip marks done on the server', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'ข้าม' }));
    expect(mocks.auth.markTourDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('ให้พาดูคอนโซลไหม')).toBeNull();
  });
  it('does not ask when tour_done_at is set', () => {
    mocks.auth.user.tour_done_at = '2026-12-13T00:00:00.000Z';
    show();
    expect(screen.queryByText('ให้พาดูคอนโซลไหม')).toBeNull();
  });
  it('guest uses sessionStorage, not the API', () => {
    mocks.auth = { user: null, isTrial: true, markTourDone: vi.fn() };
    show();
    fireEvent.click(screen.getByRole('button', { name: 'ข้าม' }));
    expect(sessionStorage.getItem('mbot2.tour_done')).toBe('1');
    expect(mocks.auth.markTourDone).not.toHaveBeenCalled();
  });
  it('does not ask while a sim is active', () => {
    mocks.sim = { state: 'running' };
    show();
    expect(screen.queryByText('ให้พาดูคอนโซลไหม')).toBeNull();
  });
  it('replay starts the tour without asking or saving', async () => {
    mocks.auth.user.tour_done_at = 'x';
    show();
    fireEvent.click(screen.getByRole('button', { name: 'ดูทัวร์อีกครั้ง' }));
    await flush();
    expect(screen.getByRole('dialog').textContent).toContain('1 / 11');
    expect(mocks.auth.markTourDone).not.toHaveBeenCalled();
  });
  it('step 8 moves to the control page and finishing returns to connect', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'เริ่มสอน' }));
    await flush();
    for (let i = 0; i < 7; i += 1) { fireEvent.click(screen.getByRole('button', { name: 'ถัดไป' })); await flush(); }
    expect(screen.getByTestId('path').textContent).toBe('/console/control');
    expect(screen.getByRole('dialog').textContent).toContain('8 / 11');
    fireEvent.keyDown(document, { key: 'Escape' });
    await flush();
    expect(screen.getByTestId('path').textContent).toBe('/console/connect');
    expect(mocks.auth.markTourDone).toHaveBeenCalledTimes(1);
  });
  it('only asks on the connect page', () => {
    show('/console/control');
    expect(screen.queryByText('ให้พาดูคอนโซลไหม')).toBeNull();
  });
});
