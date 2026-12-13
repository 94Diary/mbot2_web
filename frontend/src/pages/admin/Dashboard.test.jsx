import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard.jsx';
import { SystemStatus } from './SystemPages.jsx';

vi.mock('../../lib/api.js', () => ({ api: vi.fn(), query: vi.fn(() => '') }));
const perms = vi.hoisted(() => ({ can: () => true }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => ({ can: (p) => perms.can(p) }) }));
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
  sim_usage: { steps: [{ key: 'build', people: 6, count: 10 }, { key: 'start', people: 18, count: 95 }, { key: 'save', people: 15, count: 80 }, { key: 'goal', people: 11, count: 52 }] },
  failed_logins: { current: 31, previous: 12, last_24h: 23, threshold_24h: 20 },
  activity: {
    all: { total: 57, link: '/admin/audit?group=important', items: [{ id: 2, at: '2026-12-13T02:10:00.000Z', first_at: '2026-12-13T02:10:00.000Z', label: 'ระงับบัญชี', summary: 'ระงับ นก · สแปม', actor_name: 'ดั๊ก', count: 1, failed: false }] },
    security: { total: 33, link: '/admin/audit?group=security', items: [] },
    users: { total: 0, link: '/admin/audit?group=users', items: [] },
    system: { total: 0, link: '/admin/audit?group=system', items: [] },
  },
});
const show = () => render(<MemoryRouter><Dashboard /></MemoryRouter>);

const VISITS = { unit: 'day', at: '2026-12', tracking_since: '2026-12-13', prev_at: null, next_at: null, up: { unit: 'month', at: '2026' },
  buckets: [{ key: '2026-12-13', members: 22, trials: 9, weekend: false, before_tracking: false, future: false }],
  summary: { total: 31, counted_days: 1, avg_per_day: 31, max: { key: '2026-12-13', total: 31 }, previous: null } };
const serve = (dash) => api.mockImplementation(async (p) => (p.startsWith('/admin/dashboard/visits') ? VISITS : dash));
beforeEach(() => { api.mockReset(); perms.can = () => true; });

describe('Dashboard', () => {
  it('renders the new cards with plain Thai text', async () => {
    serve(base());
    show();
    await screen.findByText('ต้องจัดการ');
    for (const l of ['เซิร์ฟเวอร์', 'ฐานข้อมูล', 'สำรองข้อมูล', 'ดิสก์', 'ROS', 'ซิม']) expect(screen.getAllByText(l).length).toBeGreaterThan(0);
    expect(screen.getByText('เรื่องที่ควรดูวันนี้ กดเพื่อไปจัดการ')).toBeTruthy();
    expect(screen.getByText('ภาพรวมของเว็บ: ระบบทำงานปกติไหม มีอะไรต้องจัดการ และมีคนใช้มากแค่ไหน')).toBeTruthy();
    expect(screen.getByText('ดูข้อมูลย้อนหลัง:')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'ช่วงเวลาของหน้านี้' })).toBeTruthy();
    expect(screen.getByText('ครั้งที่เข้าใช้')).toBeTruthy();
    expect(screen.getByText(/นับวันละครั้งต่อคน/)).toBeTruthy();
    expect(screen.getByText(/สมาชิก 120 · guest 45/)).toBeTruthy();
    expect(screen.getAllByText(/▲ 27% จากช่วงก่อน/).length).toBeGreaterThan(0);
    expect(screen.getByText('ลำดับการใช้ซิม')).toBeTruthy();
    expect(screen.getByText('18 คน')).toBeTruthy();
    expect(screen.getByText('95 ครั้ง')).toBeTruthy();
    expect(screen.getByText('73% ของคนที่บันทึกผล')).toBeTruthy();
    expect(screen.getByText('กิจกรรมสำคัญ')).toBeTruthy();
    expect(screen.getAllByText('ใน 7 วันที่ผ่านมา').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('ดูทั้งหมด (57)')).toBeTruthy();
    expect(await screen.findByText('คนเข้าใช้เว็บ')).toBeTruthy();
    expect(screen.getByText('เลือกช่วงได้ในกราฟ')).toBeTruthy();
  });

  it('never shows raw action codes', async () => {
    serve(base());
    show();
    await screen.findByText('ระงับบัญชี');
    expect(document.body.textContent).not.toMatch(/auth\.failed|sim\.|role\.|user\.suspend/);
  });

  it('does not crash when ROS is down (bug ก)', async () => {
    serve(base());
    show();
    await screen.findByText('มีปัญหา');
  });

  it('shows no-backlog notice when todo is empty', async () => {
    serve({ ...base(), todo: [] });
    show();
    await screen.findByText('ไม่มีเรื่องค้าง');
  });

  it('hides comparisons for range=all and names the whole period', async () => {
    const b = base();
    for (const v of Object.values(b.kpi)) v.previous = null;
    b.failed_logins.previous = null;
    b.range = 'all';
    serve(b);
    show();
    fireEvent.click(await screen.findByRole('radio', { name: 'ทั้งหมด' }));
    await screen.findAllByText('ทั้งหมดตั้งแต่เริ่มเก็บข้อมูล');
    expect(screen.queryByText(/จากช่วงก่อน/)).toBeNull();
  });

  it('hides links the user may not follow', async () => {
    perms.can = () => false;
    serve(base());
    show();
    await screen.findByText('ต้องจัดการ');
    for (const t of ['ดูรายชื่อ', 'ดูภารกิจ', 'ดูทั้งหมด', 'ดูทั้งหมด (57)']) expect(screen.queryByText(t)).toBeNull();
  });

  it('links to the per-person page and the user list when allowed', async () => {
    serve(base());
    show();
    await screen.findByText('ต้องจัดการ');
    expect(screen.getByText('ดูทั้งหมด').getAttribute('href')).toBe('/admin/sim-usage?range=7d');
    expect(screen.getByText('ดูรายชื่อ').getAttribute('href')).toBe('/admin/users');
    expect(screen.getByText('ดูภารกิจ').getAttribute('href')).toBe('/admin/missions');
  });

  it('export link follows the selected range', async () => {
    serve(base());
    show();
    await screen.findByText('ต้องจัดการ');
    fireEvent.click(screen.getByRole('radio', { name: '30 วัน' }));
    await waitFor(() => expect(screen.getAllByRole('link', { name: /ส่งออก CSV ภาพรวม/ })[0].getAttribute('href')).toBe('/api/v1/admin/dashboard/export.csv?range=30d'));
  });

  it('shows mission success as dash when count is 0', async () => {
    const b = base();
    b.kpi.missions.current = { count: 0, ok: 0 };
    serve(b);
    show();
    await screen.findByText(/สำเร็จ –/);
  });

  it('says nobody used the sim when every step is zero', async () => {
    const b = base();
    b.sim_usage.steps = b.sim_usage.steps.map((s) => ({ ...s, people: 0, count: 0 }));
    serve(b);
    show();
    await screen.findByText('ยังไม่มีใครใช้ซิมในช่วงนี้');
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

describe('Dashboard when the summary fails', () => {
  it('still shows the visits card', async () => {
    api.mockImplementation(async (p) => {
      if (p.startsWith('/admin/dashboard/visits')) return VISITS;
      throw Object.assign(new Error('ล้มเหลว'), { status: 500 });
    });
    show();
    await screen.findByText('ล้มเหลว');
    expect(await screen.findByText('คนเข้าใช้เว็บ')).toBeTruthy();
  });
});

describe('Dashboard while switching range', () => {
  it('keeps describing the data on screen until the new range arrives', async () => {
    serve(base());
    show();
    await screen.findByText('ต้องจัดการ');
    expect(screen.getAllByText('ใน 7 วันที่ผ่านมา').length).toBeGreaterThan(0);
    let release;
    api.mockImplementation((p) => (p.startsWith('/admin/dashboard/visits') ? Promise.resolve(VISITS)
      : new Promise((resolve) => { release = () => resolve({ ...base(), range: '30d' }); })));
    fireEvent.click(screen.getByRole('radio', { name: '30 วัน' }));
    await waitFor(() => expect(release).toBeTypeOf('function'));
    expect(screen.queryByText('ใน 30 วันที่ผ่านมา')).toBeNull();
    expect(screen.getAllByText('ใน 7 วันที่ผ่านมา').length).toBeGreaterThan(0);
    release();
    await screen.findAllByText('ใน 30 วันที่ผ่านมา');
  });
});
