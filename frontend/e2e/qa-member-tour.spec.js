import { expect, test } from '@playwright/test';

// QA (guest + tour 2026-12-13): สมาชิกเห็นคำถามทัวร์ครั้งแรกครั้งเดียว · Tab วนใน popover · ปิดแล้วคืน focus · mock /api และ WS เอง
const MEMBER = {
  id: 'u1', email: 'nok@example.com', display_name: 'nok', role: 'member', is_owner: false, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: false, tour_done_at: null,
};
const PERMS = ['console.view', 'console.use', 'console.stop', 'history.own'];
const snapshot = {
  type: 'snapshot',
  sim: { state: 'idle', steps: {}, world: null, robots: 0, headless: false, started_at: null, error: null, sim_session: null, attempt: null, reset_started_at: null, reset_available: false },
  mission: { phase: 'idle', goal_at: {} },
  map: { junctions: [], dead_ends: [], paths: {}, robots: {}, goal: null },
  health: { ros_node_running: true, team_state_fresh: true },
};

async function setup(page) {
  const state = { me: { ...MEMBER }, tourPosts: 0, simCalls: 0 };
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    if (path.startsWith('/sim/') && request.method() !== 'GET') state.simCalls += 1;
    if (path === '/me') return route.fulfill({ json: { user: state.me, permissions: PERMS, trial: null } });
    if (path === '/me/tour/done') {
      state.tourPosts += 1;
      state.me = { ...state.me, tour_done_at: state.me.tour_done_at ?? '2026-12-13T08:00:00.000Z' };
      return route.fulfill({ json: { user: state.me, permissions: PERMS } });
    }
    if (path === '/sim/worlds') return route.fulfill({ json: { items: ['mbot2_seed7_maze'] } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true, maintenance: false } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/me/robot-prefs') return route.fulfill({ json: {} });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => {
    ws.send(JSON.stringify({ type: 'hello', logs: [], lines: [] }));
    ws.send(JSON.stringify(snapshot));
  });
  return state;
}

test('member is asked once, skip is saved once and the question does not come back', async ({ page }) => {
  const state = await setup(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/console/connect');
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click({ timeout: 2000 }).catch(() => {});
  const ask = page.getByRole('dialog', { name: 'ให้พาดูคอนโซลไหม' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'ข้าม' }).click();
  await expect(ask).toHaveCount(0);
  await expect.poll(() => state.tourPosts).toBe(1);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'เชื่อมหุ่น' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(ask).toHaveCount(0);
  expect(state.tourPosts).toBe(1);
  expect(state.simCalls).toBe(0);
});

test('tour keeps Tab inside the popover and gives focus back when closed', async ({ page }) => {
  const state = await setup(page);
  state.me.tour_done_at = '2026-12-01T00:00:00.000Z';
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/console/connect');
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click({ timeout: 2000 }).catch(() => {});
  const replay = page.getByRole('button', { name: 'ดูทัวร์อีกครั้ง' });
  await replay.focus();
  await replay.press('Enter');
  const pop = page.getByRole('dialog', { name: 'เมนูคอนโซล' });
  await expect(pop).toBeVisible();
  await expect(pop.getByRole('button', { name: 'ถัดไป' })).toBeFocused();
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Tab');
    expect(await pop.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await pop.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tour-pop')).toHaveCount(0);
  await expect(replay).toBeFocused();
  expect(state.tourPosts).toBe(0); // replay never calls the API
});
