import { expect, test } from '@playwright/test';

// QA (dashboard รอบ 2 แก้ AdminLayout): เมนูหลังบ้านบนมือถือปิดเมื่อเปลี่ยนหน้า และไม่เปิดเองเมื่อกลับมาหน้าเดิม
const OWNER = {
  id: 'o1', email: 'owner@example.com', display_name: 'ดั๊ก', role: 'admin', is_owner: true, status: 'active',
  avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: false, tour_done_at: '2026-12-01T00:00:00.000Z',
};
const PERMS = ['admin.access', 'dash.view', 'audit.view', 'data.view', 'users.view'];
const fail = { status: 500, json: { error: { code: 'INTERNAL', message: 'ทดสอบ' } } };

test('mobile admin menu closes on navigation and stays closed when coming back', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-360', 'side toggle exists only on narrow screens');
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/me') return route.fulfill({ json: { user: OWNER, permissions: PERMS, trial: null } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true, maintenance: false } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    if (path === '/admin/sim-usage') {
      return route.fulfill({ json: { range: '7d', period: {}, steps: [], items: [], total: 0, page: 1, page_size: 20 } });
    }
    return route.fulfill(fail);
  });
  await page.goto('/admin');
  await page.getByRole('dialog', { name: 'การใช้คุกกี้' }).getByRole('button', { name: 'ปฏิเสธทั้งหมด' }).click({ timeout: 2000 }).catch(() => {});
  const side = page.locator('nav.side');
  await page.getByRole('button', { name: 'เมนูหลังบ้าน' }).click();
  await expect(side).toHaveClass(/\bopen\b/);
  await side.getByRole('link', { name: 'การใช้ซิมรายคน' }).click();
  await expect(page).toHaveURL(/\/admin\/sim-usage/);
  await expect(side).not.toHaveClass(/\bopen\b/);
  await page.getByRole('link', { name: 'กลับไปภาพรวม' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(side).not.toHaveClass(/\bopen\b/);
});
