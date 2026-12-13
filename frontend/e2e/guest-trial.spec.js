import { expect, test } from '@playwright/test';

// ไม่มี backend: ตอบ /api/v1 ด้วยข้อมูลปลอมตาม docs/api.md › ลองใช้แบบ guest และทัวร์คอนโซล
async function setup(page) {
  const state = { trial: false, simCalls: [], sockets: [] };
  page.on('request', (r) => { if (r.url().includes('/api/v1/sim/')) state.simCalls.push(r.url()); });
  page.on('websocket', (ws) => { if (ws.url().includes('/ws/telemetry')) state.sockets.push(ws.url()); });
  const trial = () => ({ expires_at: new Date(Date.now() + 2 * 3600 * 1000).toISOString() });
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/me') return route.fulfill({ json: { user: null, permissions: [], trial: state.trial ? trial() : null } });
    if (path === '/auth/trial') { state.trial = true; return route.fulfill({ status: 201, json: { user: null, permissions: [], trial: trial() } }); }
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true, maintenance: false } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  return state;
}

const inside = (box, vp) => box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width + 0.5 && box.y + box.height <= vp.height + 0.5;

async function enter(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click().catch(() => {});
  await page.getByRole('button', { name: 'ลองใช้แบบ guest' }).click();
  await expect(page).toHaveURL(/\/console\/connect$/);
  await expect(page.getByText(/คุณกำลังใช้แบบ guest/)).toBeVisible();
}

test('guest tries the console without touching the simulator', async ({ page }) => {
  const state = await setup(page);
  await enter(page);
  const vp = page.viewportSize();

  await expect(page.getByRole('dialog', { name: 'ให้พาดูคอนโซลไหม' })).toBeVisible();
  await page.getByRole('button', { name: 'เริ่มสอน' }).click();
  const pop = page.locator('.tour-pop');
  for (let i = 1; i <= 11; i += 1) {
    await expect(pop).toContainText(`${i} / 11`);
    const box = await pop.boundingBox();
    expect(inside(box, vp), `step ${i} popover inside viewport`).toBe(true);
    if (i === 8) {
      await expect(page).toHaveURL(/\/console\/control$/);
      await expect(page.getByText('ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง')).toBeVisible();
      await expect(page.locator('svg[role="img"] circle[r="13"]')).toHaveCount(3);
      await expect(page.getByText(/เจอทางตัน/).first()).toBeVisible();
    }
    if (i === 11) {
      const stop = await page.locator('.estop').boundingBox();
      const overlap = box.x < stop.x + stop.width && box.x + box.width > stop.x && box.y < stop.y + stop.height && box.y + box.height > stop.y;
      expect(overlap, 'popover must not cover the stop button').toBe(false);
      await pop.getByRole('button', { name: 'เสร็จ' }).click();
    } else {
      await pop.getByRole('button', { name: 'ถัดไป' }).click();
    }
  }
  await expect(page).toHaveURL(/\/console\/connect$/);
  await expect(pop).toHaveCount(0);

  await page.getByRole('link', { name: 'เชื่อมหุ่น' }).click();
  await page.getByRole('button', { name: 'รันซิม 2 ตัว' }).click();
  await expect(page.getByText('กำลังเปิดซิม…')).toBeVisible();
  await expect(page).toHaveURL(/\/console\/demo$/);
  await expect(page.getByText('เดโม · ไม่ได้รันซิมจริง')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  expect(state.simCalls).toEqual([]);
  expect(state.sockets).toEqual([]);
});

test('Esc skips the tour and it does not come back in the same tab', async ({ page }) => {
  const state = await setup(page);
  await enter(page);
  await expect(page.getByRole('dialog', { name: 'ให้พาดูคอนโซลไหม' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'ให้พาดูคอนโซลไหม' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/คุณกำลังใช้แบบ guest/)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'ให้พาดูคอนโซลไหม' })).toHaveCount(0);
  await page.getByRole('button', { name: 'ดูทัวร์อีกครั้ง' }).click();
  await expect(page.locator('.tour-pop')).toContainText('1 / 11');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tour-pop')).toHaveCount(0);
  expect(state.simCalls).toEqual([]);
});
