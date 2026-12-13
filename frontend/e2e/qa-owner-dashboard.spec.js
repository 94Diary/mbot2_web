import { expect, test } from '@playwright/test';

// QA (owner dashboard 2026-12-13): /admin renders the new contract on desktop and 360px · mock /api/v1 เอง
const OWNER = {
  id: 'o1', email: 'owner@example.com', display_name: 'ดั๊ก', role: 'admin', is_owner: true, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: false,
};
const PERMS = ['console.view', 'console.use', 'history.own', 'admin.access', 'dash.view', 'audit.view'];
const HEALTH = [
  ['server', 'เซิร์ฟเวอร์', 'ok'], ['database', 'ฐานข้อมูล', 'ok'], ['backup', 'สำรองข้อมูล', 'warn'],
  ['disk', 'ดิสก์', 'ok'], ['ros', 'ROS', 'bad'], ['sim', 'ซิม', 'ok'],
].map(([key, label, status]) => ({ key, label, status, text: `${label} text` }));
const days = Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, members: i % 5, trials: i % 3 }));
const dashboard = (range) => ({
  range,
  period: { from: '2026-12-07', to: '2026-12-13', previous_from: range === 'all' ? null : '2026-11-30', previous_to: range === 'all' ? null : '2026-12-06' },
  health: HEALTH,
  todo: [{ kind: 'failed_logins', severity: 'bad', count: 23, text: 'ล็อกอินล้มเหลว 23 ครั้งใน 24 ชม. (เกณฑ์ 20)', link: '/admin/audit' }],
  kpi: {
    visitors: { current: { members: 120, trials: 45 }, previous: range === 'all' ? null : { members: 100, trials: 30 } },
    new_members: { current: { count: 12 }, previous: range === 'all' ? null : { count: 9 } },
    missions: { current: { count: 0, ok: 0 }, previous: range === 'all' ? null : { count: 0, ok: 0 } },
    trial_signups: { current: { count: 0 }, previous: range === 'all' ? null : { count: 0 } },
  },
  tracking_since: '2026-11-01',
  per_day: range === '7d' ? days.slice(-7) : days,
  funnel: { sim_builds: 0, sim_starts: 0, saved: 0, goal_ok: 0 },
  security: { failed_logins: { current: 31, previous: range === 'all' ? null : 12, last_24h: 23, threshold_24h: 20 }, role_changes: [] },
  recent: [{ id: 9, at: '2026-12-13T02:10:00.000Z', label: 'ระงับบัญชี', summary: 'ระงับ นก · สแปม', actor_name: null }],
});

async function mockApi(page) {
  const seen = [];
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    seen.push(path + url.search);
    if (path === '/me') return route.fulfill({ json: { user: OWNER, permissions: PERMS } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/admin/dashboard') return route.fulfill({ json: dashboard(url.searchParams.get('range') ?? '7d') });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => ws.close());
  return seen;
}

test('owner dashboard renders, fits the viewport and switches range', async ({ page }) => {
  const seen = await mockApi(page);
  await page.goto('/admin');
  const strip = page.getByRole('link', { name: /^สถานะระบบ: .* · ดูรายละเอียด$/ });
  await expect(strip).toBeVisible();
  await expect(strip).toHaveAttribute('href', '/admin/system');
  await expect(page.getByText('ล็อกอินล้มเหลว 23 ครั้งใน 24 ชม. (เกณฑ์ 20)')).toBeVisible();
  await expect(page.getByText('ยังไม่มีการเปลี่ยนบทบาท')).toBeVisible();
  await expect(page.getByText(/role\.change|user\.suspend|auth\.failed/)).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.getByRole('radio', { name: 'ทั้งหมด' }).or(page.getByRole('button', { name: 'ทั้งหมด' })).first().click();
  await expect(page.getByRole('heading', { name: 'คนเข้าต่อวัน (30 วันล่าสุด)' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'ส่งออก CSV' })).toHaveAttribute('href', '/api/v1/admin/dashboard/export.csv?range=all');
  expect(seen).toContain('/admin/dashboard?range=all');
  await expect(page.getByText(/จากช่วงก่อน/)).toHaveCount(0);
});
