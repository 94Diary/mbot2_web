import { expect, test } from '@playwright/test';

// QA: spec ต้องใช้ได้ที่ 768px ด้วย (project ใน playwright.config มีแค่ desktop และ 360)
async function mockApi(page, site = {}) {
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/me') return route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'ยังไม่ได้เข้าสู่ระบบ' } } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: true, email_signup: true, ...site } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
}

test('768px: login, register and admin login have no horizontal scroll and keep the form visible', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await mockApi(page);
  for (const path of ['/login', '/register', '/admin/login', '/login?error=GOOGLE_ACCOUNT_MISMATCH']) {
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expect(page.getByLabel('อีเมล')).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('crafted ?error= is never rendered raw', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login?error=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E');
  await expect(page.getByText('เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง')).toBeVisible();
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
  await expect(page.getByText('onerror')).toHaveCount(0);
});

test('admin login keeps entry=admin and a safe next in the Google link', async ({ page }) => {
  await mockApi(page);
  await page.goto('/admin/users?role=admin');
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' }))
    .toHaveAttribute('href', '/api/v1/auth/google/start?next=%2Fadmin%2Fusers%3Frole%3Dadmin&entry=admin');
});
