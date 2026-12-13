import { expect, test } from '@playwright/test';

// QA (กราฟคนเข้าแบบ A 2026-12-13): ไม่มีพื้น/กรอบ, ช่องไม่มีข้อมูลไม่มีแท่ง, ช่องปัจจุบันส้ม + "วันนี้",
// เสาร์-อาทิตย์เหมือนวันอื่น, แท่งไม่ล้นกรอบ, กดที่ว่างยกเลิกได้ทั้งเมาส์และนิ้ว · mock /api/v1 เอง
const OWNER = {
  id: 'o1', email: 'owner@example.com', display_name: 'ดั๊ก', role: 'admin', is_owner: true, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: false,
};
const PERMS = ['console.view', 'admin.access', 'dash.view', 'audit.view', 'data.view', 'users.view'];
const B = (key, members, trials, extra = {}) => ({ key, members, trials, weekend: false, before_tracking: false, future: false, ...extra });
const DAY_VIEW = {
  unit: 'day', at: '2026-12', tracking_since: '2026-12-02', prev_at: '2026-11', next_at: null, up: { unit: 'month', at: '2026' },
  buckets: Array.from({ length: 31 }, (_, i) => {
    const d = i + 1;
    const key = `2026-12-${String(d).padStart(2, '0')}`;
    if (d < 2) return B(key, 0, 0, { before_tracking: true });
    if (d > 28) return B(key, 0, 0, { future: true });
    if (d === 10) return B(key, 0, 0); // วันที่ไม่มีคนเข้า
    return B(key, 3 + (d % 5), d % 3, { weekend: [5, 6, 12, 13, 19, 20, 26, 27].includes(d) });
  }),
  summary: { total: 120, counted_days: 27, avg_per_day: 4.4, max: { key: '2026-12-09', total: 9 }, previous: null },
};

const ZERO = { current: { count: 0 }, previous: null };
const DASHBOARD = {
  range: '7d', period: { from: '2026-12-22', to: '2026-12-28', previous_from: null, previous_to: null },
  health: [{ key: 'server', label: 'เซิร์ฟเวอร์', status: 'ok', text: 'ok' }], todo: [],
  kpi: { visitors: { current: { members: 1, trials: 0 }, previous: null }, new_members: ZERO, missions: { current: { count: 0, ok: 0 }, previous: null }, trial_signups: ZERO },
  tracking_since: '2026-12-02', sim_usage: { steps: [] },
  failed_logins: { current: 0, previous: null, last_24h: 0, threshold_24h: 20 },
  activity: Object.fromEntries(['all', 'security', 'users', 'system'].map((k) => [k, { total: 0, link: '/admin/audit', items: [] }])),
};

async function open(page) {
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/me') return route.fulfill({ json: { user: OWNER, permissions: PERMS } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/admin/dashboard/visits') return route.fulfill({ json: DAY_VIEW });
    if (path === '/admin/dashboard') return route.fulfill({ json: DASHBOARD });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => ws.close());
  await page.goto('/admin');
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click({ timeout: 2000 }).catch(() => {});
  await expect(page.getByRole('button', { name: /^28 ธ\.ค\. 2569: สมาชิก/ })).toBeVisible();
}

const bar = (page, d) => page.getByRole('button', { name: new RegExp(`^${d} ธ\\.ค\\. 2569:`) });

test('plain bars: no fill/border, empty slot has no bar, weekend looks like weekday', async ({ page }) => {
  await open(page);
  const style = (d) => bar(page, d).evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, border: s.borderTopWidth, shadow: s.boxShadow, outline: s.outlineStyle, opacity: s.opacity, n: el.querySelectorAll('.vb').length };
  });
  const weekday = await style(9);
  const weekend = await style(12);
  expect(weekday.bg).toBe('rgba(0, 0, 0, 0)');
  expect(weekday.border).toBe('0px');
  expect(weekday.shadow).toBe('none');
  expect(weekday.outline).toBe('none');
  expect({ ...weekend, n: 0 }).toEqual({ ...weekday, n: 0 });
  expect((await style(10)).n).toBe(0);
  // แท่งและป้ายต้องอยู่ในกรอบของกราฟ ไม่ล้นขึ้นไปทับข้อความด้านบน
  const box = await page.locator('.chart').evaluate((el) => {
    const c = el.getBoundingClientRect();
    const items = [...el.querySelectorAll('.vbar')].map((v) => v.getBoundingClientRect());
    return { top: c.top, bottom: c.bottom, minTop: Math.min(...items.map((r) => r.top)), maxBottom: Math.max(...items.map((r) => r.bottom)) };
  });
  expect(box.minTop).toBeGreaterThanOrEqual(box.top - 0.5);
  expect(box.maxBottom).toBeLessThanOrEqual(box.bottom + 0.5);
});

test('current slot is bold orange with "วันนี้" and readable in both themes', async ({ page }) => {
  await open(page);
  const now = bar(page, 28);
  await expect(now).toContainText('วันนี้');
  for (const theme of ['theme-dark', 'theme-light']) {
    await page.evaluate((t) => { document.documentElement.classList.remove('theme-dark', 'theme-light'); document.documentElement.classList.add(t); }, theme);
    const r = await now.evaluate((el) => {
      const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; })
        .reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
      const css = getComputedStyle(document.documentElement);
      const hex = (h) => [1, 3, 5].map((i) => parseInt(h.trim().slice(i, i + 2), 16));
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const n = getComputedStyle(el.querySelector('.tick-n'));
      const word = getComputedStyle(el.querySelector('.tick-now'));
      const bgs = ['--solid', '--bg'].map((v) => hex(css.getPropertyValue(v)));
      return { weight: Number(n.fontWeight), same: n.color === word.color, min: Math.min(...bgs.flatMap((bg) => [ratio(rgb(n.color), bg), ratio(rgb(word.color), bg)])) };
    });
    expect(r.weight).toBeGreaterThanOrEqual(700);
    expect(r.same).toBe(true);
    expect(r.min, theme).toBeGreaterThanOrEqual(4.5);
  }
});

test('pick dims the others and a click/tap on an empty spot of the chart clears it', async ({ page }, info) => {
  await open(page);
  const opacity = (d) => bar(page, d).locator('.bars').evaluate((el) => getComputedStyle(el).opacity);
  const pick = bar(page, 20);
  if (info.project.name === 'mobile-360') await pick.tap(); else await pick.click(); // มุมมองวันไม่มีการเจาะลง จึงอยู่หน้าเดิม
  await expect.poll(() => opacity(21)).toBe('0.35');
  expect(await opacity(20)).toBe('1');
  // หาจุดบนกราฟที่ "ว่าง" จริง (ไม่อยู่ในช่อง .vbar ใด) แล้วกดตรงนั้น
  const spot = await page.locator('.chart-wrap').evaluate((wrap) => {
    const r = wrap.getBoundingClientRect();
    for (let y = r.top + 1; y < r.bottom; y += 4) {
      for (let x = Math.max(r.left, 0) + 1; x < Math.min(r.right, innerWidth); x += 3) {
        const el = document.elementFromPoint(x, y);
        if (el && wrap.contains(el) && !el.closest('.vbar')) return { x, y };
      }
    }
    return null;
  });
  expect(spot, 'ไม่มีจุดว่างบนกราฟให้กดยกเลิก: ทุกจุดเป็นช่อง .vbar').not.toBeNull();
  if (info.project.name === 'mobile-360') await page.touchscreen.tap(spot.x, spot.y); else await page.mouse.click(spot.x, spot.y);
  await expect.poll(() => opacity(21)).toBe('1');
});

test('document click listener: no leak across remounts and other buttons still work', async ({ page }, info) => {
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const clicks = async () => {
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
    return listeners.filter((l) => l.type === 'click').length;
  };
  const base = await clicks();
  // สลับมุมมองไปมาหลายรอบ: กราฟถูก mount ใหม่ทุกครั้ง (key เปลี่ยน) ต้องไม่สะสม listener
  for (let k = 0; k < 3; k += 1) {
    await page.getByRole('button', { name: 'ขึ้นไปดูรายเดือน' }).click();
    await page.getByRole('button', { name: 'วันนี้' }).click();
    await expect(bar(page, 28)).toBeVisible();
  }
  expect(await clicks()).toBe(base);
  // เลือกแท่งแล้วกดปุ่มอื่นของหน้า: ปุ่มนั้นยังทำงาน และการเลือกถูกยกเลิก
  const opacity = (d) => bar(page, d).locator('.bars').evaluate((el) => getComputedStyle(el).opacity);
  if (info.project.name === 'mobile-360') await bar(page, 27).tap(); else await bar(page, 27).click();
  await expect.poll(() => opacity(26)).toBe('0.35');
  await page.getByRole('button', { name: 'guest', exact: true }).click();
  await expect(page.getByRole('button', { name: 'guest', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => opacity(26)).toBe('0.35'); // legend ไม่ยกเลิกการเลือก
  await page.getByText('คนเข้าใช้เว็บ').click();
  await expect.poll(() => opacity(26)).toBe('1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.locator('.chart-scroll').screenshot({ path: `/tmp/claude-1000/s/066895877269/scratchpad/chart-${info.project.name}.png` });
});
