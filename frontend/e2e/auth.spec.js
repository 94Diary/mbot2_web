import { expect, test } from '@playwright/test';

// ไม่มี backend: ตอบ /api/v1 ด้วยข้อมูลปลอมตาม docs/api.md › บัญชีและ Google, สมัครด้วยอีเมล
const TOKEN = 'tok-q3V0dW1lX2VtYWlsX3NpZ251cF90b2tlbl9mb3JfZTJl';
const MEMBER = {
  id: 'u1', email: 'nok@example.com', display_name: 'nok', role: 'member', is_owner: false, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: true,
};
const PERMS = ['console.view', 'console.use', 'history.own'];

/**
 * me: ผู้ใช้ที่ล็อกอินอยู่ (null = ยังไม่ล็อกอิน) · calls นับคำขอตาม path
 * /auth/signup/complete ตั้ง me ให้คำขอถัดไป · PATCH /me คืน needs_display_name: false
 */
async function mockApi(page, { site = {}, me = null } = {}) {
  const state = { me, calls: {}, bodies: {} };
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    state.calls[path] = (state.calls[path] ?? 0) + 1;
    if (request.postData()) state.bodies[path] = request.postDataJSON();
    if (path === '/auth/register') {
      return route.fulfill({ status: 410, json: { error: { code: 'EMAIL_SIGNUP_REQUIRED', message: 'สมัครด้วยรหัสยืนยันทางอีเมลที่หน้าสมัครสมาชิก' } } });
    }
    if (path === '/auth/signup/send-code') {
      return route.fulfill({ json: { email: String(state.bodies[path].email).trim().toLowerCase(), expires_in_s: 600, resend_after_s: 60 } });
    }
    if (path === '/auth/signup/verify-code') {
      if (state.bodies[path].code !== '048213') {
        const message = 'รหัสไม่ถูกต้อง เหลือโอกาสอีก 4 ครั้ง';
        return route.fulfill({ status: 400, json: { error: { code: 'INVALID_CODE', message, attempts_left: 4, fields: { code: message } } } });
      }
      return route.fulfill({ json: { signup_token: TOKEN, expires_at: '2026-12-12T08:45:00.000Z' } });
    }
    if (path === '/auth/signup/complete') {
      state.me = { ...MEMBER };
      return route.fulfill({ status: 201, json: { user: state.me, permissions: PERMS } });
    }
    if (path === '/me' && request.method() === 'PATCH') {
      state.me = { ...state.me, display_name: state.bodies[path].display_name, needs_display_name: false };
      return route.fulfill({ json: { user: state.me, permissions: PERMS } });
    }
    if (path === '/me') {
      if (!state.me) return route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'ยังไม่ได้เข้าสู่ระบบ' } } });
      return route.fulfill({ json: { user: state.me, permissions: PERMS } });
    }
    if (path === '/site') {
      return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: true, email_signup: true, ...site } });
    }
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/missions') return route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 20 } });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  // คอนโซลเปิด WebSocket เอง · ปิดทิ้งให้หน้าแสดงสถานะออฟไลน์ (ไม่เกี่ยวกับเทสนี้)
  await page.routeWebSocket('**/ws/**', (ws) => ws.close());
  return state;
}

async function declineCookies(page) {
  // แถบคุกกี้ลอยทับปุ่มล่างสุดบนจอแคบ ผู้ใช้จริงต้องเลือกก่อน
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click();
}

async function horizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test('login page shows every part', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' }))
    .toHaveAttribute('href', '/api/v1/auth/google/start?next=%2Fconsole&entry=login');
  await expect(page.getByLabel('อีเมล')).toBeVisible();
  await expect(page.getByLabel('รหัสผ่าน', { exact: true })).toHaveAttribute('type', 'password');
  await expect(page.getByRole('link', { name: 'ลืมรหัสผ่าน?' })).toHaveAttribute('href', '/contact');
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'สมัครสมาชิก' })).toHaveAttribute('href', '/register');
  await expect(page.getByRole('link', { name: 'กลับหน้าแรก' })).toHaveAttribute('href', '/');
});

test('register page shows every part of step 1', async ({ page }) => {
  await mockApi(page);
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'สมัครสมาชิก' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'สมัครด้วย Google' })).toBeVisible();
  await expect(page.getByText('ขั้นที่ 1 จาก 3 · กรอกอีเมล')).toBeVisible();
  await expect(page.getByLabel('อีเมล')).toBeVisible();
  await expect(page.getByLabel('ชื่อที่แสดง')).toHaveCount(0);
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'ข้อตกลงการใช้งาน' })).toHaveAttribute('href', '/terms');
  await expect(main.getByRole('link', { name: 'นโยบายความเป็นส่วนตัว' })).toHaveAttribute('href', '/privacy');
});

test('email sign-up reaches the console after naming', async ({ page }) => {
  const urls = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) urls.push(frame.url()); });
  const api = await mockApi(page);
  await page.goto('/register');
  await declineCookies(page);

  await page.getByLabel('อีเมล').fill('Nok@Example.com');
  await page.getByRole('button', { name: 'ส่งรหัสยืนยัน' }).click();
  await expect(page.getByText('ขั้นที่ 2 จาก 3 · ใส่รหัสยืนยัน')).toBeVisible();
  await expect(page.getByText('nok@example.com')).toBeVisible();
  await expect(page.getByLabel('รหัสยืนยัน 6 หลัก')).toBeFocused();
  await expect(page.getByRole('button', { name: 'ส่งรหัสอีกครั้ง' })).toBeDisabled();
  expect(await horizontalOverflow(page), 'step 2').toBeLessThanOrEqual(0);

  await page.getByLabel('รหัสยืนยัน 6 หลัก').fill('111111');
  await page.getByRole('button', { name: 'ยืนยันรหัส' }).click();
  await expect(page.getByText('รหัสไม่ถูกต้อง เหลือโอกาสอีก 4 ครั้ง')).toBeVisible();

  await page.getByLabel('รหัสยืนยัน 6 หลัก').fill('048 213');
  await expect(page.getByLabel('รหัสยืนยัน 6 หลัก')).toHaveValue('048213');
  await page.getByRole('button', { name: 'ยืนยันรหัส' }).click();
  await expect(page.getByText('ขั้นที่ 3 จาก 3 · ตั้งรหัสผ่าน')).toBeVisible();
  await expect(page.getByLabel('รหัสผ่าน', { exact: true })).toBeFocused();
  expect(await horizontalOverflow(page), 'step 3').toBeLessThanOrEqual(0);

  // token อยู่ในหน่วยความจำของหน้าเท่านั้น
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stored).not.toContain('tok-');

  await page.getByLabel('รหัสผ่าน', { exact: true }).fill('maze-runner-8');
  await page.getByLabel('ยืนยันรหัสผ่าน', { exact: true }).fill('maze-runner-8');
  await page.getByRole('button', { name: 'สร้างบัญชี' }).click();
  expect(api.bodies['/auth/signup/complete']).toEqual({ signup_token: TOKEN, password: 'maze-runner-8' });

  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('heading', { name: 'ตั้งชื่อที่แสดง' })).toBeVisible();
  await expect(page.getByLabel('ชื่อที่แสดง')).toHaveValue('nok');
  expect(await horizontalOverflow(page), '/welcome').toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }).click();
  await expect(page).toHaveURL(/\/console/);
  expect(api.bodies['/me']).toEqual({ display_name: 'nok' });

  expect(urls.join(' ')).not.toContain('tok-');
  const storedAfter = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(storedAfter).not.toContain('tok-');
  expect(api.calls['/auth/register'] ?? 0).toBe(0);
});

test('mismatched confirm does not call complete', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/register');
  await declineCookies(page);
  await page.getByLabel('อีเมล').fill('nok@example.com');
  await page.getByRole('button', { name: 'ส่งรหัสยืนยัน' }).click();
  await page.getByLabel('รหัสยืนยัน 6 หลัก').fill('048213');
  await page.getByRole('button', { name: 'ยืนยันรหัส' }).click();
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill('maze-runner-8');
  await page.getByLabel('ยืนยันรหัสผ่าน', { exact: true }).fill('maze-runner-9');
  await page.getByRole('button', { name: 'สร้างบัญชี' }).click();
  await expect(page.getByText('รหัสผ่านทั้งสองช่องไม่ตรงกัน')).toBeVisible();
  await expect(page.getByLabel('ยืนยันรหัสผ่าน', { exact: true })).toBeFocused();
  expect(api.calls['/auth/signup/complete'] ?? 0).toBe(0);
});

test('email sign-up disabled message', async ({ page }) => {
  await mockApi(page, { site: { email_signup: false } });
  await page.goto('/register');
  await expect(page.getByText('ตอนนี้สมัครด้วยอีเมลไม่ได้')).toBeVisible();
  await expect(page.getByRole('link', { name: 'สมัครด้วย Google' })).toBeVisible();
  await expect(page.getByLabel('อีเมล')).toHaveCount(0);
});

test('unnamed member is sent to welcome and back', async ({ page }) => {
  await mockApi(page, { me: { ...MEMBER } });
  await page.goto('/console/history');
  await expect(page).toHaveURL(/\/welcome$/);
  await declineCookies(page);
  await page.getByLabel('ชื่อที่แสดง').fill('นกน้อย');
  await page.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }).click();
  await expect(page).toHaveURL(/\/console\/history$/);
});

test('existing member never sees welcome', async ({ page }) => {
  await mockApi(page, { me: { ...MEMBER, display_name: 'นก', needs_display_name: false } });
  await page.goto('/console/history');
  await expect(page).toHaveURL(/\/console\/history$/);
  await page.goto('/welcome');
  await expect(page).toHaveURL(/\/console$|\/console\//);
});

test('error from Google is shown', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login?error=SUSPENDED');
  await expect(page.getByText('บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('Google button is hidden when not configured', async ({ page }) => {
  await mockApi(page, { site: { google_login: false } });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' })).toHaveCount(0);
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'สมัครสมาชิก' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'สมัครด้วย Google' })).toHaveCount(0);
  await expect(page.getByText('หรือใช้อีเมล')).toHaveCount(0);
});

test('no horizontal scroll on login and register', async ({ page }) => {
  await mockApi(page);
  for (const path of ['/login', '/register', '/admin/login']) {
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    expect(await horizontalOverflow(page), path).toBeLessThanOrEqual(0);
  }
});

test('light theme renders the light Google button', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mbot2.theme', 'light'));
  await mockApi(page);
  await page.goto('/login');
  const google = page.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' });
  await expect(google).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(google).toHaveCSS('color', 'rgb(31, 31, 31)');
});

test('reduced motion leaves the maze trail fully drawn without animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/login');
  const route = page.locator('.auth-route').first();
  await expect(route).toHaveCSS('animation-name', 'none');
  await expect(route).toHaveCSS('stroke-dashoffset', '0px');
});
