import { expect, test } from '@playwright/test';

// ไม่มี backend: ตอบ /api/v1 และ WS ด้วยข้อมูลปลอมตาม docs/api.md › ซิม คอนโซลสด และรีเซ็ตซิม
const MEMBER = {
  id: 'u1', email: 'nok@example.com', display_name: 'nok', role: 'member', is_owner: false, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: false,
};
const PERMS = ['console.view', 'console.use', 'console.stop', 'history.own'];

const sim = (patch = {}) => ({
  state: 'running', steps: { build: 'skip', gazebo: 'done', bridge: 'done', link: 'done' },
  world: 'Map1_Walled', robots: 1, headless: false, started_at: '2026-12-12T08:00:00.000Z', error: null,
  sim_session: 1, attempt: 1, reset_started_at: null, reset_available: true, ...patch,
});
const snapshot = (simPatch = {}) => ({
  type: 'snapshot',
  sim: sim(simPatch),
  mission: { phase: 'recording', world: 'Map1_Walled', robot_count: 1, started_at: '2026-12-12T08:00:00.000Z', goal_at: {} },
  map: { junctions: [], dead_ends: [], paths: {}, robots: {}, goal: null },
  health: { ros_node_running: true, team_state_fresh: true },
});

async function setup(page) {
  const state = { sockets: [], resetBodies: [] };
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    if (path === '/me') return route.fulfill({ json: { user: MEMBER, permissions: PERMS } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: true, email_signup: true } });
    if (path === '/sim/reset') {
      state.resetBodies.push(request.postDataJSON());
      return route.fulfill({ status: 202, json: { ...sim({ state: 'resetting' }), saved_mission_id: null } });
    }
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/me/robot-prefs') return route.fulfill({ json: {} });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => {
    state.sockets.push(ws);
    ws.send(JSON.stringify({ type: 'hello', logs: [], lines: [] }));
    ws.send(JSON.stringify(snapshot()));
  });
  state.push = (simPatch) => state.sockets.at(-1).send(JSON.stringify(snapshot(simPatch)));
  return state;
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('reset flow: ask, post save:false, show resetting, then next attempt', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/console/control');
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click().catch(() => {});
  await expect(page.getByText(/ทดลองครั้งที่ 1 · รอบที่ 1/)).toBeVisible();

  await page.getByRole('button', { name: 'รีเซ็ตซิม', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'รีเซ็ตซิม?' });
  await expect(dialog.getByRole('button', { name: 'ยกเลิก' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'บันทึกแล้วรีเซ็ต' })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  const request = page.waitForRequest((r) => r.url().endsWith('/api/v1/sim/reset') && r.method() === 'POST');
  await dialog.getByRole('button', { name: 'ไม่บันทึก รีเซ็ตเลย' }).click();
  expect((await request).postDataJSON()).toEqual({ save: false });
  await expect(dialog).toHaveCount(0);

  state.push({ state: 'resetting', reset_started_at: '2026-12-12T08:03:05.120Z' });
  await expect(page.getByText('กำลังพาหุ่นกลับจุดเริ่ม…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'รีเซ็ตซิม', exact: true })).toBeDisabled();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  state.push({ attempt: 2 });
  await expect(page.getByText(/ทดลองครั้งที่ 1 · รอบที่ 2/)).toBeVisible();
  await expect(page.getByText('รีเซ็ตเสร็จ · เริ่มรอบที่ 2')).toBeVisible();
});

test('reset is disabled with a reason when the robot code has no reset service', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/console/control');
  await expect(page.getByRole('button', { name: 'รีเซ็ตซิม', exact: true })).toBeEnabled();
  state.push({ reset_available: false });
  await expect(page.getByRole('button', { name: 'รีเซ็ตซิม', exact: true })).toBeDisabled();
  await expect(page.getByText('รีเซ็ตยังใช้ไม่ได้: โค้ดหุ่นยังไม่มีบริการรีเซ็ต')).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test('a failed reset leaves the sim running and tells the user to retry', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/console/control');
  await expect(page.getByText(/ทดลองครั้งที่ 1 · รอบที่ 1/)).toBeVisible();
  state.push({ error: { code: 'RESET_FAILED', message: 'หุ่นไม่ตอบ' } });
  await expect(page.getByText(/รีเซ็ตไม่สำเร็จ: หุ่นไม่ตอบ/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'รีเซ็ตซิม', exact: true })).toBeEnabled();
});
