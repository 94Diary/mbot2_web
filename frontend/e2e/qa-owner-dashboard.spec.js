import { expect, test } from '@playwright/test';

// QA (owner dashboard 2026-12-13): /admin renders the new contract on desktop and 360px · mock /api/v1 เอง
const OWNER = {
  id: 'o1', email: 'owner@example.com', display_name: 'ดั๊ก', role: 'admin', is_owner: true, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: false,
};
const PERMS = ['console.view', 'console.use', 'history.own', 'admin.access', 'dash.view', 'audit.view', 'data.view', 'users.view'];
const HEALTH = [
  ['server', 'เซิร์ฟเวอร์', 'ok'], ['database', 'ฐานข้อมูล', 'ok'], ['backup', 'สำรองข้อมูล', 'warn'],
  ['disk', 'ดิสก์', 'ok'], ['ros', 'ROS', 'bad'], ['sim', 'ซิม', 'ok'],
].map(([key, label, status]) => ({ key, label, status, text: `${label} text` }));
const B = (key, members, trials, extra = {}) => ({ key, members, trials, weekend: false, before_tracking: false, future: false, ...extra });
const DAY_VIEW = {
  unit: 'day', at: '2026-12', tracking_since: '2026-12-05', prev_at: '2026-11', next_at: null, up: { unit: 'month', at: '2026' },
  buckets: Array.from({ length: 31 }, (_, i) => {
    const d = i + 1;
    const key = `2026-12-${String(d).padStart(2, '0')}`;
    if (d < 5) return B(key, 0, 0, { before_tracking: true });
    if (d > 13) return B(key, 0, 0, { future: true });
    return B(key, d % 7, d % 3, { weekend: d === 5 || d === 6 || d === 12 || d === 13 });
  }),
  summary: { total: 60, counted_days: 9, avg_per_day: 6.7, max: { key: '2026-12-11', total: 9 }, previous: null },
};
const MONTH_VIEW = {
  unit: 'month', at: '2026', tracking_since: '2026-12-05', prev_at: null, next_at: null, up: { unit: 'year', at: null },
  buckets: Array.from({ length: 12 }, (_, i) => (i === 11 ? B('2026-12', 39, 8, { counted_days: 9, avg_members: 4.3, avg_trials: 0.9 }) : B(`2026-${String(i + 1).padStart(2, '0')}`, 0, 0, { before_tracking: true }))),
  summary: { total: 47, counted_days: 9, avg_per_day: 5.2, max: { key: '2026-12', total: 47 }, previous: null },
};
const group = (total, items = []) => ({ total, link: '/admin/audit?group=x', items });
const dashboard = (range) => ({
  range,
  period: { from: '2026-12-07', to: '2026-12-13', previous_from: range === 'all' ? null : '2026-11-30', previous_to: range === 'all' ? null : '2026-12-06' },
  health: HEALTH,
  todo: [{ kind: 'failed_logins', severity: 'bad', count: 23, text: 'เข้าสู่ระบบไม่สำเร็จ 23 ครั้งใน 24 ชม. (เกณฑ์ 20)', link: '/admin/audit?action=auth.failed' }],
  kpi: {
    visitors: { current: { members: 120, trials: 45 }, previous: range === 'all' ? null : { members: 100, trials: 30 } },
    new_members: { current: { count: 12 }, previous: range === 'all' ? null : { count: 9 } },
    missions: { current: { count: 0, ok: 0 }, previous: range === 'all' ? null : { count: 0, ok: 0 } },
    trial_signups: { current: { count: 0 }, previous: range === 'all' ? null : { count: 0 } },
  },
  tracking_since: '2026-12-05',
  sim_usage: { steps: STEPS },
  failed_logins: { current: 31, previous: range === 'all' ? null : 12, last_24h: 23, threshold_24h: 20 },
  activity: {
    all: group(57, [{ id: 9, at: '2026-12-13T02:10:00.000Z', first_at: '2026-12-13T02:10:00.000Z', label: 'ระงับบัญชี', summary: 'ระงับ นก · สแปมที่ส่งข้อความยาวมากๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆ', actor_name: null, count: 1, failed: false }]),
    security: group(33), users: group(0), system: group(0),
  },
});
const STEPS = [{ key: 'build', people: 6, count: 10 }, { key: 'start', people: 18, count: 95 }, { key: 'save', people: 15, count: 80 }, { key: 'goal', people: 11, count: 52 }];

async function mockApi(page) {
  const seen = [];
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    seen.push(path + url.search);
    if (path === '/me') return route.fulfill({ json: { user: OWNER, permissions: PERMS } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/admin/dashboard/visits') return route.fulfill({ json: url.searchParams.get('unit') === 'month' ? MONTH_VIEW : DAY_VIEW });
    if (path === '/admin/sim-usage') {
      return route.fulfill({ json: { range: '7d', period: {}, steps: STEPS, total: 1, page: 1, page_size: 20,
        items: [{ user_id: 'u1', display_name: 'นก', avatar_color: '#3b82f6', builds: 2, starts: 9, saves: 0, goals: 0, last_at: '2026-12-13T04:20:00.000Z' }] } });
    }
    if (path === '/admin/dashboard') return route.fulfill({ json: dashboard(url.searchParams.get('range') ?? '7d') });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => ws.close());
  return seen;
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const dismissCookies = (page) => page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click().catch(() => {});

test('dashboard shows plain Thai cards, fits the viewport and switches range', async ({ page }, info) => {
  const seen = await mockApi(page);
  await page.goto('/admin');
  await dismissCookies(page);
  const strip = page.getByRole('link', { name: /^สถานะระบบ: .* · ดูรายละเอียด$/ });
  await expect(strip).toBeVisible();
  await expect(strip).toHaveAttribute('href', '/admin/system');
  await expect(page.getByText('เข้าสู่ระบบไม่สำเร็จ 23 ครั้งใน 24 ชม. (เกณฑ์ 20)')).toBeVisible();
  await expect(page.getByText('ลำดับการใช้ซิม')).toBeVisible();
  await expect(page.getByText('18 คน')).toBeVisible();
  if (info.project.name === 'desktop') {
    // ช่องที่อยู่แถวเดียวกันต้องมี ชื่อขั้น / จำนวนคน / จำนวนครั้ง ตรงแนวกัน
    const rows = await page.locator('.usage-step').evaluateAll((els) => els.map((e) => [0, 1, 2].map((k) => Math.round(e.children[k].getBoundingClientRect().top))));
    const byRow = new Map();
    for (const r of rows) byRow.set(r[0], [...(byRow.get(r[0]) ?? []), r]);
    for (const group of byRow.values()) for (let i = 0; i < 3; i += 1) expect(new Set(group.map((r) => r[i])).size).toBe(1);
  }
  await expect(page.getByText('กิจกรรมสำคัญ')).toBeVisible();
  await expect(page.getByRole('link', { name: 'ดูทั้งหมด (57)' })).toBeVisible();
  await page.getByRole('tab', { name: 'ความปลอดภัย' }).click();
  await expect(page.getByRole('link', { name: 'ดูทั้งหมด (33)' })).toBeVisible();
  await expect(page.getByText(/role\.change|user\.suspend|auth\.failed|sim\.start/)).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.getByRole('radio', { name: 'ทั้งหมด' }).click();
  await expect(page.getByRole('link', { name: 'ส่งออก CSV ภาพรวม' })).toHaveAttribute('href', '/api/v1/admin/dashboard/export.csv?range=all');
  await expect(page.getByText('ทั้งหมดตั้งแต่เริ่มเก็บข้อมูล').first()).toBeVisible();
  expect(seen).toContain('/admin/dashboard?range=all');
  await expect(page.getByText(/จากช่วงก่อน/)).toHaveCount(0);
});

test('visits chart: keyboard, tap-to-select then drill, no horizontal overflow', async ({ page }, info) => {
  const seen = await mockApi(page);
  await page.goto('/admin');
  await dismissCookies(page);
  await expect(page.getByText('คนเข้าใช้เว็บ')).toBeVisible();
  await page.getByRole('radio', { name: 'เดือน' }).click();
  const bar = page.getByRole('button', { name: /ธันวาคม 2569: เฉลี่ยวันละ สมาชิก 4.3 คน, guest 0.9 คน/ });
  await expect(bar).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // ทัช/เมาส์
  const drilled = () => seen.filter((u) => u.includes('unit=day&at=2026-12')).length;
  const before = drilled();
  if (info.project.name === 'mobile-360') {
    await bar.tap();
    await expect(page.getByRole('status').filter({ hasText: 'ธันวาคม 2569 · เฉลี่ยวันละ สมาชิก 4.3' })).toBeVisible();
    expect(drilled()).toBe(before);
    await bar.tap();
  } else {
    await bar.click();
  }
  await expect.poll(drilled).toBeGreaterThan(before);
  await expect(page.getByRole('button', { name: 'ขึ้นไปดูรายเดือน' })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // คีย์บอร์ด: เข้ากราฟด้วย Tab แล้ว Enter บนแท่งเดือนเจาะลง
  await page.getByRole('button', { name: 'ขึ้นไปดูรายเดือน' }).click();
  const bar2 = page.getByRole('button', { name: /ธันวาคม 2569: เฉลี่ยวันละ สมาชิก 4.3/ });
  await expect(bar2).toBeVisible();
  const n = drilled();
  await page.mouse.move(0, 0); // เมาส์ที่ค้างอยู่เหนือช่องอื่นหลังกดปุ่มขึ้นไปจะ hover ทับโฟกัส (ดูรายงาน QA)
  await bar2.focus();
  await expect(page.getByRole('status').filter({ hasText: 'ธันวาคม 2569 · เฉลี่ยวันละ สมาชิก 4.3' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(drilled).toBeGreaterThan(n);
});

test('sim usage page opens from the card and from the side menu', async ({ page }, info) => {
  await mockApi(page);
  await page.goto('/admin');
  await dismissCookies(page);
  await page.getByRole('link', { name: 'ดูทั้งหมด', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/sim-usage\?range=7d$/);
  await expect(page.getByRole('heading', { name: 'การใช้ซิมรายคน' })).toBeVisible();
  await expect(page.getByText('นก', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'ดูภารกิจ' })).toHaveAttribute('href', '/admin/missions?user=u1');
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  if (info.project.name !== 'mobile-360') await expect(page.getByRole('link', { name: 'การใช้ซิมรายคน' })).toBeVisible();
  await page.getByRole('link', { name: /กลับไปภาพรวม/ }).click();
  await expect(page).toHaveURL(/\/admin$/);
});
