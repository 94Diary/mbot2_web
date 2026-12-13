import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard.jsx';
import { SystemStatus } from './SystemPages.jsx';

vi.mock('../../lib/api.js', () => ({ api: vi.fn(), query: vi.fn(() => '') }));
vi.mock('../../lib/auth.jsx', () => ({ ROLE_LABEL: { member: 'สมาชิก', admin: 'ผู้ดูแล', owner: 'เจ้าของระบบ' }, useAuth: () => ({ can: () => true }) }));
import { api } from '../../lib/api.js';

const health = (ros = 'bad') => [
  { key: 'server', label: 'เซิร์ฟเวอร์', status: 'ok', text: 'ทำงาน 3 วัน · Node v22' },
  { key: 'database', label: 'ฐานข้อมูล', status: 'ok', text: 'SQLite · 12 MB' },
  { key: 'backup', label: 'สำรองข้อมูล', status: 'warn', text: 'ล่าสุด 30 ชม. ที่แล้ว (เกิน 26 ชม.)' },
  { key: 'disk', label: 'ดิสก์', status: 'ok', text: 'ว่าง 40 GB' },
  { key: 'ros', label: 'ROS', status: ros, text: 'ยังไม่เชื่อม' },
  { key: 'sim', label: 'ซิม', status: 'ok', text: 'ไม่มีซิมรันอยู่' },
];
const base = () => ({
  range: '7d', period: {}, health: health(), todo: [{ kind: 'backup', severity: 'warn', text: 'สำรองข้อมูลล่าสุดเกิน 26 ชม.', link: '/admin/backups' }],
  kpi: {
    visitors: { current: { members: 120, trials: 45 }, previous: { members: 100, trials: 30 } },
    new_members: { current: { count: 12 }, previous: { count: 9 } },
    missions: { current: { count: 80, ok: 52 }, previous: { count: 70, ok: 40 } },
    trial_signups: { current: { count: 5 }, previous: { count: 3 } },
  },
  tracking_since: '2026-12-13',
  per_day: [{ day: '2026-12-12', members: 15, trials: 4 }, { day: '2026-12-13', members: 22, trials: 9 }],
  funnel: { sim_builds: 10, sim_starts: 95, saved: 80, goal_ok: 52 },
  security: { failed_logins: { current: 31, previous: 12, last_24h: 23, threshold_24h: 20 }, role_changes: [{ id: 1, at: '2026-12-12T09:30:00.000Z', actor_name: 'ดั๊ก', target_name: 'นก', from_role: 'member', to_role: 'admin' }] },
  recent: [{ id: 2, at: '2026-12-13T02:10:00.000Z', label: 'ระงับบัญชี', summary: 'ระงับ นก · สแปม', actor_name: 'ดั๊ก' }],
});
const show = () => render(<MemoryRouter><Dashboard /></MemoryRouter>);

beforeEach(() => api.mockReset());

describe('Dashboard', () => {
  it('renders the contract example', async () => {
    api.mockResolvedValue(base());
    show();
    await screen.findByText('ต้องจัดการ');
    for (const l of ['เซิร์ฟเวอร์', 'ฐานข้อมูล', 'สำรองข้อมูล', 'ดิสก์', 'ROS', 'ซิม']) expect(screen.getAllByText(l).length).toBeGreaterThan(0);
    expect(screen.getByText('คนเข้า (รวมรายวัน)')).toBeTruthy();
    expect(screen.getByText(/สมาชิก 120 · guest 45/)).toBeTruthy();
    expect(screen.getAllByText(/▲ 27% จากช่วงก่อน/).length).toBeGreaterThan(0);
    expect(screen.getByText('นก: สมาชิก → ผู้ดูแล')).toBeTruthy();
  });

  it('does not crash when ROS is down (bug ก)', async () => {
    api.mockResolvedValue(base());
    show();
    await screen.findByText('มีปัญหา');
  });

  it('shows no-backlog notice when todo is empty', async () => {
    api.mockResolvedValue({ ...base(), todo: [] });
    show();
    await screen.findByText('ไม่มีเรื่องค้าง');
  });

  it('hides comparisons for range=all', async () => {
    const b = base();
    for (const v of Object.values(b.kpi)) v.previous = null;
    b.security.failed_logins.previous = null;
    api.mockResolvedValue(b);
    show();
    await screen.findByText('ต้องจัดการ');
    expect(screen.queryByText(/จากช่วงก่อน/)).toBeNull();
  });

  it('shows empty chart text when tracking_since is null', async () => {
    api.mockResolvedValue({ ...base(), tracking_since: null });
    show();
    await screen.findByText('ยังไม่มีข้อมูลคนเข้า เริ่มนับหลังอัปเดตนี้');
  });

  it('never prints raw audit actions', async () => {
    api.mockResolvedValue(base());
    show();
    await screen.findByText('ระงับบัญชี');
    expect(screen.queryByText(/user\.suspend|role\.change/)).toBeNull();
  });

  it('export link follows the selected range', async () => {
    api.mockResolvedValue(base());
    show();
    await screen.findByText('ต้องจัดการ');
    fireEvent.click(screen.getByRole('radio', { name: '30 วัน' }));
    await waitFor(() => expect(screen.getByRole('link', { name: /ส่งออก CSV/ }).getAttribute('href')).toBe('/api/v1/admin/dashboard/export.csv?range=30d'));
  });

  it('shows mission success as dash when count is 0', async () => {
    const b = base();
    b.kpi.missions.current = { count: 0, ok: 0 };
    api.mockResolvedValue(b);
    show();
    await screen.findByText(/สำเร็จ –/);
  });
});

describe('SystemStatus', () => {
  it('renders cards from health', async () => {
    api.mockResolvedValue({ health: health(), server: { uptime_s: 1, node: 'v22' }, database: { size_bytes: 1 }, missions_24h: { saved: 0, users: 0 }, messages_new: 0 });
    render(<MemoryRouter><SystemStatus /></MemoryRouter>);
    await screen.findByText('ล่าสุด 30 ชม. ที่แล้ว (เกิน 26 ชม.)');
    expect(screen.getByText('ควรตรวจ')).toBeTruthy();
  });
});
