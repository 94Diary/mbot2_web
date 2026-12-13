import { expect, test } from '@playwright/test';

// ไม่มี backend: ตอบ /api/v1 และ WS ด้วยข้อมูลปลอมตาม docs/api.md › หน้ารันซิมและคอนโซล (2026-12-13)
const MEMBER = {
  id: 'u1', email: 'nok@example.com', display_name: 'nok', role: 'member', is_owner: false, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: false,
};
const PERMS = ['console.view', 'console.use', 'console.stop', 'history.own'];
const START = '2026-12-13T08:00:00.000Z';
const FINISHED_AT = '2026-12-13T08:02:13.400Z';
const rect = (x, y, w = 0.3, h = 0.3) => ({ x, y, w, h, yaw: 0 });
const layout = (world) => ({
  world, frame: 'world', bounds: { min_x: -1.6, min_y: -1.2, max_x: 1.9, max_y: 1.2 },
  lines: [rect(-0.8, 0.6, 0.025, 0.4)], walls: [rect(0.2, -0.6, 0.4, 0.02)], starts: [rect(-1.45, -0.8)], goals: [rect(1.75, 0.8)],
});

const sim = (patch = {}) => ({
  state: 'running', steps: { build: 'skip', gazebo: 'done', bridge: 'done', link: 'done' },
  world: 'MapReal1', robots: 2, headless: false, started_at: START, error: null,
  sim_session: 1, attempt: 1, reset_started_at: null, reset_available: true, ...patch,
});
const MISSIONS = {
  running: { phase: 'recording', goal_at: {}, goal_elapsed_s: {}, finished_at: null },
  finished: {
    phase: 'recording', finished_at: FINISHED_AT, result: 'ok',
    goal_at: { mbot1: '2026-12-13T08:01:25.100Z', mbot2: FINISHED_AT }, goal_elapsed_s: { mbot1: 85.1, mbot2: 133.4 },
  },
  handled: { phase: 'idle', started_at: null, goal_at: {}, goal_elapsed_s: {}, finished_at: null },
};
MISSIONS.idle = MISSIONS.handled;
const snapshot = (kind, simPatch = {}) => ({
  type: 'snapshot',
  sim: sim(kind === 'idle' ? { state: 'idle', ...simPatch } : simPatch),
  mission: { world: 'MapReal1', robot_count: 2, started_at: START, ended_at: null, ...MISSIONS[kind] },
  map: { junctions: [], dead_ends: [], paths: { mbot1: [[-1.4, -0.8], [-0.8, -0.8], [-0.8, 0.6]] }, robots: {}, goal: null },
  health: { ros_node_running: true, team_state_fresh: true },
});

async function setup(page, kind = 'running') {
  const state = { sockets: [], calls: [], kind };
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    state.calls.push(`${request.method()} ${path}`);
    if (path === '/me') return route.fulfill({ json: { user: MEMBER, permissions: PERMS } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: true, email_signup: true } });
    if (path === '/sim/worlds') return route.fulfill({ json: { items: ['Map1_Walled', 'MapReal1'] } });
    if (path.startsWith('/sim/worlds/')) return route.fulfill({ json: layout(decodeURIComponent(path.split('/')[3])) });
    if (path === '/mission/save') return route.fulfill({ status: 201, json: { id: 57 } });
    if (path === '/mission/discard' || path === '/sim/stop') return route.fulfill({ status: path === '/sim/stop' ? 202 : 204, json: sim({ state: 'stopping' }) });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/me/robot-prefs') return route.fulfill({ json: {} });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => {
    state.sockets.push(ws);
    ws.send(JSON.stringify({ type: 'hello', logs: [], lines: [] }));
    ws.send(JSON.stringify(snapshot(state.kind)));
  });
  state.push = (nextKind, simPatch) => { state.kind = nextKind; state.sockets.at(-1).send(JSON.stringify(snapshot(nextKind, simPatch))); };
  return state;
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const open = async (page, path) => {
  await page.goto(path);
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click().catch(() => {});
};
const head = (page, name) => page.getByRole('button', { name, exact: true });

test('connect page: choosing a world shows its layout preview and the run button still works', async ({ page }) => {
  const state = await setup(page, 'idle');
  await open(page, '/console/connect');
  await expect(page.getByRole('img', { name: 'ตัวอย่างผังสนาม Map1_Walled' })).toBeVisible();
  await page.getByLabel('สนามในซิม').selectOption('MapReal1');
  await expect(page.getByRole('img', { name: 'ตัวอย่างผังสนาม MapReal1' })).toBeVisible();
  await expect(page.getByText(/ขนาดราว 3.5 × 2.4 ม./)).toBeVisible();
  await expect(page.getByRole('button', { name: /^รันซิม \d ตัว$/ })).toBeEnabled();
  expect(state.calls).toContain('GET /sim/worlds/MapReal1/layout');
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test('running: save and discard are greyed, the four buttons stay on screen', async ({ page }) => {
  await setup(page, 'running');
  await open(page, '/console/control');
  await expect(head(page, 'จบภารกิจ')).toBeEnabled();
  await expect(head(page, 'บันทึก')).toBeDisabled();
  await expect(head(page, 'ทิ้งผล')).toBeDisabled();
  await expect(head(page, 'รีเซ็ตซิม')).toBeEnabled();
  for (const name of ['จบภารกิจ', 'บันทึก', 'ทิ้งผล', 'รีเซ็ตซิม']) {
    const box = await head(page, name).boundingBox();
    const width = page.viewportSize().width;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test('layout switch: off by default, on draws the real maze under the robot lines and is remembered', async ({ page }) => {
  const state = await setup(page, 'running');
  await open(page, '/console/control');
  const toggle = page.getByLabel('แสดงผังเขาวงกตจริง');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(state.calls.some((c) => c.includes('/layout'))).toBe(false);
  await toggle.click();
  await expect(page.locator('[data-testid="layout"]')).toHaveCount(1);
  expect(state.calls).toContain('GET /sim/worlds/MapReal1/layout');
  await page.reload();
  await expect(page.getByLabel('แสดงผังเขาวงกตจริง')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="layout"]')).toHaveCount(1);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test('finished: clock stops, per-robot times show, save keeps the sim open on the same page', async ({ page }) => {
  const state = await setup(page, 'finished');
  await open(page, '/console/control');
  await expect(page.getByText(/หยุดเวลาที่ 02:13/)).toBeVisible();
  await expect(page.locator('.clock')).toHaveText('02:13');
  await expect(page.getByText('ถึงใน 01:25')).toBeVisible();
  await expect(page.getByText('ถึงเป้าหมาย 2/2 ตัว')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.clock')).toHaveText('02:13');

  await head(page, 'บันทึก').click();
  const dialog = page.getByRole('dialog', { name: 'บันทึกภารกิจ' });
  expect(state.calls).not.toContain('POST /mission/save');
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const request = page.waitForRequest((r) => r.url().endsWith('/api/v1/mission/save') && r.method() === 'POST');
  await dialog.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await request;
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/console\/control$/);
  await expect(page.getByText('บันทึกภารกิจ #57 แล้ว · กด รีเซ็ตซิม เพื่อเริ่มรอบใหม่')).toBeVisible();

  // หลังบันทึก: ซิมยังเปิด ผลไม่ค้างแล้ว → บันทึก/ทิ้งผลจาง จบภารกิจ/รีเซ็ตซิมกดได้
  state.push('handled');
  await expect(page.getByText(/ซิมยังเปิดอยู่ · กด รีเซ็ตซิม/)).toBeVisible();
  await expect(head(page, 'บันทึก')).toBeDisabled();
  await expect(head(page, 'ทิ้งผล')).toBeDisabled();
  await expect(head(page, 'จบภารกิจ')).toBeEnabled();
  await expect(head(page, 'รีเซ็ตซิม')).toBeEnabled();
  await head(page, 'รีเซ็ตซิม').click();
  await expect(page.getByRole('dialog', { name: 'เริ่มรอบใหม่?' })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test('finished: "จบภารกิจ" then "ทิ้งผลแล้วจบ" discards, stops the sim, and shows the closed page', async ({ page }) => {
  const state = await setup(page, 'finished');
  await open(page, '/console/control');
  await head(page, 'จบภารกิจ').click();
  const dialog = page.getByRole('dialog', { name: 'จบภารกิจนี้?' });
  await expect(dialog.getByRole('button', { name: 'บันทึกแล้วจบ' })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await dialog.getByRole('button', { name: 'ทิ้งผลแล้วจบ' }).click();
  await expect(page.getByText('ซิมปิดแล้ว')).toBeVisible();
  await expect(page.getByText('ทิ้งผลรอบนี้แล้ว')).toBeVisible();
  await expect(page.getByRole('link', { name: 'รันซิมอีกครั้ง' })).toBeVisible();
  const calls = state.calls.filter((c) => /mission\/discard|sim\/stop/.test(c));
  expect(calls).toEqual(['POST /mission/discard', 'POST /sim/stop']);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
