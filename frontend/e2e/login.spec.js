import { expect, test } from '@playwright/test';

// ไม่มี backend: ตอบ /api/v1 ด้วยข้อมูลปลอม เพื่อเทสเฉพาะพฤติกรรมของหน้าเว็บ
async function mockApi(page, { login } = {}) {
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/login') return route.fulfill(login);
    if (path === '/me') return route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'ยังไม่ได้เข้าสู่ระบบ' } } });
    if (path === '/site') return route.fulfill({ json: { registration: 'open' } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
}

test('login form is labelled and hides the password', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ' })).toBeVisible();
  await expect(page.getByLabel('อีเมล')).toBeVisible();
  await expect(page.getByLabel('รหัสผ่าน', { exact: true })).toHaveAttribute('type', 'password');
});

test('wrong password shows the backend message', async ({ page }) => {
  await mockApi(page, { login: { status: 401, json: { error: { code: 'INVALID_CREDENTIALS', message: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' } } } });
  await page.goto('/login');
  await page.getByLabel('อีเมล').fill('member@team.local');
  await page.getByLabel('รหัสผ่าน', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible();
});

test('login page has no horizontal scroll', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
