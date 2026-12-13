import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RobotPrefsProvider } from '../../lib/robots.jsx';
import { TelemetryProvider } from '../../lib/TelemetryProvider.jsx';
import { TelemetryContext } from '../../lib/telemetry.jsx';
import { Control } from './Control.jsx';

const auth = vi.hoisted(() => ({ current: null }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => auth.current }));
vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('../../lib/toast.jsx', () => ({ useToast: () => toast }));
import { api } from '../../lib/api.js';

const show = () => render(
  <MemoryRouter><RobotPrefsProvider><TelemetryProvider><Control /></TelemetryProvider></RobotPrefsProvider></MemoryRouter>,
);

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
beforeEach(() => {
  api.mockReset();
  toast.mockReset();
  vi.stubGlobal('WebSocket', vi.fn());
});

describe('Control as a guest', () => {
  it('shows the labelled sample instead of an empty console', () => {
    auth.current = { user: null, isTrial: true, can: () => false, refresh: vi.fn() };
    show();
    expect(screen.getByText('ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง')).toBeTruthy();
    expect(screen.getAllByText('ตัวอย่าง').length).toBeGreaterThanOrEqual(2);
    for (const n of ['MBOT-1', 'MBOT-2', 'MBOT-3']) expect(screen.getAllByText(n).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/เจอทางตัน/).length).toBeGreaterThan(0);
    expect(screen.queryByText('ยังไม่มีภารกิจที่กำลังทำ')).toBeNull();
    expect(screen.getByRole('button', { name: /จบภารกิจ/ }).disabled).toBe(true);
    expect(WebSocket).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
  });

  it('members never see sample labels', () => {
    auth.current = { user: { id: 'u1' }, isTrial: false, can: () => true, refresh: vi.fn() };
    api.mockResolvedValue({});
    vi.stubGlobal('WebSocket', vi.fn(function Socket() { this.close = vi.fn(); }));
    show();
    expect(screen.queryByText('ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง')).toBeNull();
    expect(screen.queryByText('ตัวอย่าง')).toBeNull();
  });
});

// ---- ปุ่ม 4 ปุ่มตามสถานะ (headState) ----
const START = '2026-12-13T08:00:00.000Z';
const FINISHED_AT = '2026-12-13T08:02:13.400Z';
const simOf = (patch = {}) => ({
  state: 'running', steps: {}, world: 'MapReal1', robots: 2, started_at: START, error: null,
  sim_session: 3, attempt: 2, reset_available: true, ...patch,
});
const missionOf = (patch = {}) => ({
  phase: 'recording', world: 'MapReal1', robot_count: 2, started_at: START, ended_at: null, finished_at: null,
  result: 'ok', goal_at: {}, goal_elapsed_s: {}, ...patch,
});
const MAP = { junctions: [], dead_ends: [], paths: {}, robots: {}, goal: null };
const reached = { goal_at: { mbot1: '2026-12-13T08:01:25.100Z', mbot2: FINISHED_AT }, goal_elapsed_s: { mbot1: 85.1, mbot2: 133.4 } };

function showState({ sim = {}, mission = {}, can = () => true } = {}) {
  auth.current = { user: { id: 'u1' }, isTrial: false, can, refresh: vi.fn() };
  const value = { sim: simOf(sim), mission: missionOf(mission), map: MAP, logs: [], lines: [], connection: 'connected', sample: false };
  return render(
    <TelemetryContext.Provider value={value}>
      <RobotPrefsProvider>
        <MemoryRouter initialEntries={['/console/control']}>
          <Routes>
            <Route path="/console/control" element={<Control />} />
            <Route path="/console/missions/:id" element={<p>หน้ารายละเอียดภารกิจ</p>} />
          </Routes>
        </MemoryRouter>
      </RobotPrefsProvider>
    </TelemetryContext.Provider>,
  );
}
const button = (name) => screen.getByRole('button', { name });
const bodyOf = (path) => api.mock.calls.find(([p]) => p === path)?.[1];
const paths = () => api.mock.calls.map(([p]) => p).filter((p) => p !== '/me/robot-prefs');

describe('Control head buttons', () => {
  beforeEach(() => {
    api.mockImplementation(async (path) => (path === '/mission/save' ? { id: 57 } : {}));
  });

  it('running: four buttons, save and discard greyed, every active button asks first', async () => {
    const user = userEvent.setup();
    showState();
    for (const name of ['จบภารกิจ', 'บันทึก', 'ทิ้งผล', 'รีเซ็ตซิม']) expect(button(name)).toBeTruthy();
    expect(button('บันทึก').disabled).toBe(true);
    expect(button('ทิ้งผล').disabled).toBe(true);
    await user.click(button('จบภารกิจ'));
    expect(screen.getByRole('dialog', { name: 'จบภารกิจนี้?' })).toBeTruthy();
    expect(screen.getByText(/ปิดซิมและหุ่นทุกตัว แผนที่และ log/)).toBeTruthy();
    await user.click(button('ยกเลิก'));
    await user.click(button('รีเซ็ตซิม'));
    expect(screen.getByRole('dialog', { name: 'รีเซ็ตซิม?' })).toBeTruthy();
    expect(api).not.toHaveBeenCalledWith('/sim/stop', expect.anything());
    expect(api).not.toHaveBeenCalledWith('/sim/reset', expect.anything());
  });

  it('finished: the clock stops at the finish time and the notice says so', async () => {
    vi.useFakeTimers();
    const { container } = showState({ mission: { finished_at: FINISHED_AT, ...reached } });
    expect(container.querySelector('.clock').textContent).toBe('02:13');
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(container.querySelector('.clock').textContent).toBe('02:13');
    expect(screen.getByText(/หุ่นถึงเป้าหมายครบทุกตัวแล้ว หยุดเวลาที่ 02:13/)).toBeTruthy();
    expect(screen.getAllByText('ถึงเป้าหมายครบทุกตัว').length).toBeGreaterThan(0);
    expect(screen.getByText('ถึงใน 01:25')).toBeTruthy();
    expect(button('บันทึก').disabled).toBe(false);
    expect(button('ทิ้งผล').disabled).toBe(false);
  });

  it('finished: save stays on the page and tells how to start a new round', async () => {
    const user = userEvent.setup();
    showState({ mission: { finished_at: FINISHED_AT, ...reached } });
    await user.click(button('บันทึก'));
    expect(paths()).toEqual([]);
    await user.click(within(screen.getByRole('dialog', { name: 'บันทึกภารกิจ' })).getByRole('button', { name: 'บันทึก' }));
    expect(bodyOf('/mission/save')).toEqual({ method: 'POST', body: { map_name: null } });
    expect(toast).toHaveBeenCalledWith('บันทึกภารกิจ #57 แล้ว · กด รีเซ็ตซิม เพื่อเริ่มรอบใหม่');
    expect(screen.queryByText('หน้ารายละเอียดภารกิจ')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('finished: discard asks first, then stays on the page', async () => {
    const user = userEvent.setup();
    showState({ mission: { finished_at: FINISHED_AT, ...reached } });
    await user.click(button('ทิ้งผล'));
    expect(paths()).toEqual([]);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ทิ้งผล' }));
    expect(paths()).toEqual(['/mission/discard']);
    expect(toast).toHaveBeenCalledWith('ทิ้งผลแล้ว');
  });

  it('finished: "บันทึกแล้วจบ" saves, then stops the sim, then shows the closed page', async () => {
    const user = userEvent.setup();
    showState({ mission: { finished_at: FINISHED_AT, ...reached } });
    await user.click(button('จบภารกิจ'));
    const dialog = screen.getByRole('dialog', { name: 'จบภารกิจนี้?' });
    expect(within(dialog).getByText(/ผลรอบที่ 2 ยังไม่ได้บันทึก/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'บันทึกแล้วจบ' }));
    expect(paths()).toEqual(['/mission/save', '/sim/stop']);
    expect(screen.getByText('ซิมปิดแล้ว')).toBeTruthy();
    expect(screen.getByText('บันทึกภารกิจ #57 แล้ว')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ดูผลภารกิจ' }).getAttribute('href')).toBe('/console/missions/57');
    expect(screen.getByRole('link', { name: 'รันซิมอีกครั้ง' }).getAttribute('href')).toBe('/console/connect');
  });

  it('closed page gives way to a new sim that reuses the same session number but started later', async () => {
    const user = userEvent.setup();
    const tree = (sim) => (
      <TelemetryContext.Provider value={{ sim, mission: missionOf({ finished_at: FINISHED_AT, ...reached }), map: MAP, logs: [], lines: [], connection: 'connected', sample: false }}>
        <RobotPrefsProvider><MemoryRouter><Control /></MemoryRouter></RobotPrefsProvider>
      </TelemetryContext.Provider>
    );
    auth.current = { user: { id: 'u1' }, isTrial: false, can: () => true, refresh: vi.fn() };
    const view = render(tree(simOf()));
    await user.click(button('จบภารกิจ'));
    await user.click(button('ทิ้งผลแล้วจบ'));
    expect(screen.getByText('ซิมปิดแล้ว')).toBeTruthy();
    view.rerender(tree(simOf({ started_at: '2026-12-13T09:30:00.000Z' })));
    expect(screen.queryByText('ซิมปิดแล้ว')).toBeNull();
    expect(button('รีเซ็ตซิม')).toBeTruthy();
  });

  it('finished: "ทิ้งผลแล้วจบ" discards, stops, and shows the closed page without a result link', async () => {
    const user = userEvent.setup();
    showState({ mission: { finished_at: FINISHED_AT, ...reached } });
    await user.click(button('จบภารกิจ'));
    await user.click(button('ทิ้งผลแล้วจบ'));
    expect(paths()).toEqual(['/mission/discard', '/sim/stop']);
    expect(screen.getByText('ทิ้งผลรอบนี้แล้ว')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'ดูผลภารกิจ' })).toBeNull();
  });

  it('finished: a rejected save never stops the sim and keeps the dialog open', async () => {
    const user = userEvent.setup();
    api.mockImplementation(async (path) => { if (path === '/mission/save') throw new Error('ชื่อยาวเกินไป'); return {}; });
    showState({ mission: { finished_at: FINISHED_AT, ...reached } });
    await user.click(button('จบภารกิจ'));
    await user.click(button('บันทึกแล้วจบ'));
    expect(paths()).toEqual(['/mission/save']);
    expect(toast).toHaveBeenCalledWith('ชื่อยาวเกินไป', 'err');
    expect(screen.getByRole('dialog', { name: 'จบภารกิจนี้?' })).toBeTruthy();
    expect(screen.queryByText('ซิมปิดแล้ว')).toBeNull();
  });

  it('finished: if stopping fails after saving, the result is not lost and the user is told to retry', async () => {
    const user = userEvent.setup();
    api.mockImplementation(async (path) => { if (path === '/sim/stop') throw new Error('หุ่นไม่ตอบ'); return { id: 57 }; });
    showState({ mission: { finished_at: FINISHED_AT, ...reached } });
    await user.click(button('จบภารกิจ'));
    await user.click(button('บันทึกแล้วจบ'));
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('บันทึกภารกิจ #57 แล้ว แต่ปิดซิมไม่สำเร็จ'), 'err');
    expect(screen.queryByText('ซิมปิดแล้ว')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('handled: only end and reset are active; reset asks to start a new round and sends save:false', async () => {
    const user = userEvent.setup();
    const { container } = showState({ mission: { phase: 'idle', started_at: null } });
    expect(button('บันทึก').disabled).toBe(true);
    expect(button('ทิ้งผล').disabled).toBe(true);
    expect(container.querySelector('.clock')).toBeNull();
    expect(screen.getByText(/ซิมยังเปิดอยู่ · กด รีเซ็ตซิม เพื่อเล่นรอบใหม่/)).toBeTruthy();
    await user.click(button('รีเซ็ตซิม'));
    const dialog = screen.getByRole('dialog', { name: 'เริ่มรอบใหม่?' });
    expect(paths()).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'รีเซ็ตซิม' }));
    expect(bodyOf('/sim/reset')).toEqual({ method: 'POST', body: { save: false } });
  });

  it('handled: end only closes the sim, with the short wording', async () => {
    const user = userEvent.setup();
    showState({ mission: { phase: 'idle' } });
    await user.click(button('จบภารกิจ'));
    expect(screen.getByText('ปิดซิมและหุ่นทุกตัว')).toBeTruthy();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'จบภารกิจ' }));
    expect(paths()).toEqual(['/sim/stop']);
  });

  it('greys out reset with the reason when the robot code has no reset service', () => {
    showState({ sim: { reset_available: false } });
    expect(button('รีเซ็ตซิม').disabled).toBe(true);
    expect(screen.getByText('รีเซ็ตยังใช้ไม่ได้: โค้ดหุ่นยังไม่มีบริการรีเซ็ต')).toBeTruthy();
  });

  it('stopping: every button is greyed out', () => {
    showState({ sim: { state: 'stopping' }, mission: { phase: 'ended', ended_at: FINISHED_AT } });
    for (const name of ['จบภารกิจ', 'บันทึก', 'ทิ้งผล', 'รีเซ็ตซิม']) expect(button(name).disabled).toBe(true);
  });

  it('ended with the sim off: saving goes to the mission page', async () => {
    const user = userEvent.setup();
    showState({ sim: { state: 'idle' }, mission: { phase: 'ended', ended_at: FINISHED_AT } });
    expect(button('จบภารกิจ').disabled).toBe(true);
    expect(button('รีเซ็ตซิม').disabled).toBe(true);
    await user.click(button('บันทึก'));
    await user.click(within(screen.getByRole('dialog', { name: 'บันทึกภารกิจ' })).getByRole('button', { name: 'บันทึก' }));
    expect(await screen.findByText('หน้ารายละเอียดภารกิจ')).toBeTruthy();
  });

  it('hides stop-type buttons without console.stop but keeps save and discard', () => {
    showState({ mission: { finished_at: FINISHED_AT, ...reached }, can: (perm) => perm !== 'console.stop' });
    expect(screen.queryByRole('button', { name: 'จบภารกิจ' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'รีเซ็ตซิม' })).toBeNull();
    expect(button('บันทึก').disabled).toBe(false);
    expect(button('ทิ้งผล').disabled).toBe(false);
  });

  it('without console.use: only end and reset are offered, and end is the plain close', async () => {
    const user = userEvent.setup();
    showState({ mission: { finished_at: FINISHED_AT, ...reached }, can: (perm) => perm !== 'console.use' });
    expect(screen.queryByRole('button', { name: 'บันทึก' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ทิ้งผล' })).toBeNull();
    await user.click(button('จบภารกิจ'));
    expect(screen.queryByRole('button', { name: 'บันทึกแล้วจบ' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'จบภารกิจนี้?' })).toBeTruthy();
  });
});

describe('Control layout switch', () => {
  const layout = {
    world: 'MapReal1', frame: 'world', bounds: { min_x: 0, min_y: 0, max_x: 2, max_y: 1 },
    lines: [{ x: 1, y: 0.5, w: 1, h: 0.03, yaw: 0 }], walls: [], starts: [], goals: [],
  };
  beforeEach(() => {
    localStorage.clear();
    api.mockImplementation(async (path) => (path === '/sim/worlds/MapReal1/layout' ? layout : {}));
  });

  it('is off by default (no request), then loads the mission world and draws it', async () => {
    const user = userEvent.setup();
    const { container } = showState();
    expect(screen.getByLabelText('แสดงผังเขาวงกตจริง').getAttribute('aria-pressed')).toBe('false');
    expect(paths()).toEqual([]);
    await user.click(screen.getByLabelText('แสดงผังเขาวงกตจริง'));
    await screen.findByRole('img', { name: /แผนที่/ });
    expect(paths()).toEqual(['/sim/worlds/MapReal1/layout']);
    expect(container.querySelector('[data-testid="layout"]')).toBeTruthy();
  });

  it('tells the user when the layout cannot be loaded, and the map still works', async () => {
    localStorage.setItem('mbot2.mapLayout', '1');
    api.mockImplementation(async () => { throw new Error('x'); });
    showState();
    expect(await screen.findByText('โหลดผังไม่ได้')).toBeTruthy();
  });

  it('is hidden without console.use', () => {
    showState({ can: (perm) => perm !== 'console.use' });
    expect(screen.queryByLabelText('แสดงผังเขาวงกตจริง')).toBeNull();
  });
});

