import { expect, test } from '@playwright/test';

// QA (T10): /welcome guard ไม่มีทางลัดเข้าหน้าสมาชิก และไม่วนลูป · mock /api/v1 เอง ไม่ต้องมี backend
const MEMBER = {
  id: 'u1', email: 'nok@example.com', display_name: 'nok', role: 'member', is_owner: false, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: true,
};
const PERMS = ['console.view', 'console.use', 'history.own'];

async function mockApi(page, me) {
  const state = { me, navigations: 0 };
  state.urls = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) { state.navigations++; state.urls.push(frame.url()); } });
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    if (path === '/me' && request.method() === 'PATCH') {
      state.me = { ...state.me, display_name: request.postDataJSON().display_name, needs_display_name: false };
      return route.fulfill({ json: { user: state.me, permissions: PERMS } });
    }
    if (path === '/me') {
      if (!state.me) return route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'ยังไม่ได้เข้าสู่ระบบ' } } });
      return route.fulfill({ json: { user: state.me, permissions: PERMS } });
    }
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => ws.close());
  return state;
}

test('unnamed member opening /account is sent to /welcome and comes back', async ({ page }) => {
  await mockApi(page, { ...MEMBER });
  await page.goto('/account');
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('heading', { name: 'ตั้งชื่อที่แสดง' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'บัญชีของฉัน' })).toHaveCount(0);
  await page.getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click();
  await page.getByLabel('ชื่อที่แสดง').fill('นกน้อย');
  await page.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('heading', { name: 'บัญชีของฉัน' })).toBeVisible();
});

test('unnamed member cannot reach the console by URL', async ({ page }) => {
  await mockApi(page, { ...MEMBER });
  for (const path of ['/console', '/console/control', '/console/missions/1']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/welcome$/);
  }
});

test('guest on /welcome lands on /login without looping', async ({ page }) => {
  const state = await mockApi(page, null);
  await page.goto('/welcome');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ', exact: true })).toBeVisible();
  await expect(page.getByLabel('อีเมล')).toBeEditable();
  // StrictMode (dev) fires each Navigate twice; a loop would go back to /welcome after /login
  const paths = state.urls.map((url) => new URL(url).pathname);
  expect(paths.slice(paths.indexOf('/login')).every((path) => path === '/login'), paths.join(' ')).toBe(true);
});

test('/welcome has no horizontal scroll', async ({ page }) => {
  await mockApi(page, { ...MEMBER, display_name: 'ชื่อยาวมากๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆๆ', email: 'a-very-long-address-for-wrapping@example-school.ac.th' });
  await page.goto('/welcome');
  await expect(page.getByRole('heading', { name: 'ตั้งชื่อที่แสดง' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
