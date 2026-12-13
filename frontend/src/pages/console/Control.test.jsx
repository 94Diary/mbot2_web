import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RobotPrefsProvider } from '../../lib/robots.jsx';
import { TelemetryProvider } from '../../lib/TelemetryProvider.jsx';
import { Control } from './Control.jsx';

const auth = vi.hoisted(() => ({ current: null }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => auth.current }));
vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));
import { api } from '../../lib/api.js';

const show = () => render(
  <MemoryRouter><RobotPrefsProvider><TelemetryProvider><Control /></TelemetryProvider></RobotPrefsProvider></MemoryRouter>,
);

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  api.mockReset();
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
