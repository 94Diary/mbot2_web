import { expect, test } from '@playwright/test';

// QA: แถวคำแนะนำ + ตัวนับใต้ช่องชื่อ (/welcome, /account) ทั้งสองธีม · mock /api/v1 เอง
const BASE = {
  id: 'u1', email: 'a-very-long-address-for-wrapping@example-school.ac.th', display_name: 'nok', role: 'member', is_owner: false,
  status: 'active', avatar_color: '#1B9BD1', has_password: true, email_verified: true, needs_display_name: true,
};
const PERMS = ['console.view', 'console.use', 'history.own'];

async function mockApi(page, me, theme) {
  await page.addInitScript((value) => localStorage.setItem('mbot2.theme', value), theme);
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    if (path === '/me' && request.method() === 'PATCH') {
      return route.fulfill({ json: { user: { ...me, display_name: request.postDataJSON().display_name, needs_display_name: false }, permissions: PERMS } });
    }
    if (path === '/me') return route.fulfill({ json: { user: me, permissions: PERMS } });
    if (path === '/site') return route.fulfill({ json: { title: 'mBot2 Maze Ops', registration: 'open', google_login: false, email_signup: true } });
    if (path === '/announcements/active') return route.fulfill({ json: { items: [] } });
    return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
  });
  await page.routeWebSocket('**/ws/**', (ws) => ws.close());
}

function luminance([r, g, b]) {
  const c = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

for (const theme of ['dark', 'light']) {
  for (const route of ['/welcome', '/account']) {
    test(`${route} name hint row fits and is readable (${theme})`, async ({ page }, info) => {
      await mockApi(page, { ...BASE, needs_display_name: route === '/welcome' }, theme);
      await page.goto(route);
      const input = page.getByLabel('ชื่อที่แสดง');
      await expect(input).toBeVisible();
      const consent = page.getByRole('button', { name: 'ปฏิเสธทั้งหมด' });
      if (await consent.isVisible().catch(() => false)) await consent.click();
      await input.fill('น้ำค้าง ใจดี');
      const hint = page.locator('.namehint');
      await expect(hint).toContainText('ใช้ได้เฉพาะตัวอักษรและตัวเลข');
      await expect(hint).toContainText('12/40');

      const box = await hint.evaluate((el) => {
        const field = el.closest('.field') ?? el.parentElement;
        const r = el.getBoundingClientRect(); const f = field.getBoundingClientRect();
        const [text, count] = [...el.children].map((c) => c.getBoundingClientRect());
        return { r: [r.left, r.right], f: [f.left, f.right], text: [text.right, text.top], count: [count.left, count.top, count.right] };
      });
      expect(box.r[0]).toBeGreaterThanOrEqual(box.f[0] - 0.5);
      expect(box.r[1]).toBeLessThanOrEqual(box.f[1] + 0.5);
      expect(box.count[2]).toBeLessThanOrEqual(box.f[1] + 0.5);
      expect(box.text[0]).toBeLessThanOrEqual(box.count[0] + 0.5); // ข้อความไม่ทับตัวนับ
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      // contrast ของตัวนับกับพื้นหลังที่ทึบตัวแรก
      const colors = await page.locator('.namecount').evaluate((el) => {
        const parse = (s) => s.match(/[\d.]+/g).map(Number);
        let bg = null; let n = el;
        while (n && !bg) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length < 4 || c[3] >= 0.9) bg = c; n = n.parentElement; }
        return { fg: parse(getComputedStyle(el).color), bg: bg ?? parse(getComputedStyle(document.body).backgroundColor) };
      });
      const [l1, l2] = [luminance(colors.fg), luminance(colors.bg)].sort((a, b) => b - a);
      expect((l1 + 0.05) / (l2 + 0.05)).toBeGreaterThanOrEqual(4.5);

      // เกิน 40 → ตัวนับเปลี่ยนเป็นสีแดง (class over) และยังมีตัวเลขบอก ไม่ใช่สีอย่างเดียว
      await input.fill('ก'.repeat(41));
      await expect(page.locator('.namecount')).toHaveText('41/40');
      await expect(page.locator('.namecount')).toHaveClass(/over/);
      await page.screenshot({ path: info.outputPath(`namehint-${route.slice(1)}-${theme}.png`), fullPage: true });
    });
  }
}
