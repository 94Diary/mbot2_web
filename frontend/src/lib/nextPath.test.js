import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { googleStartHref, safeNextPath } from './nextPath.js';

// ชุดกรณีกลางที่ backend ใช้ด้วย ห้ามคัดลอกกรณีมาไว้ในไฟล์นี้
// ใน jsdom `URL` เป็นของ jsdom ที่ node:fs ไม่รับ จึงสร้าง path จาก import.meta.dirname แทน
const casesFile = resolve(import.meta.dirname, '../../../docs/contracts/next-path-cases.json');
const { cases } = JSON.parse(readFileSync(casesFile, 'utf8'));

describe('safeNextPath', () => {
  it('loads the shared contract cases', () => {
    expect(cases.length).toBeGreaterThan(10);
  });

  it.each(cases.map((c) => [JSON.stringify(c.next)?.slice(0, 60), c.admin, c]))('%s (admin=%s)', (_label, _admin, c) => {
    expect(safeNextPath(c.next, c.admin)).toBe(c.expected);
  });
});

describe('googleStartHref', () => {
  it('keeps a safe next and marks the login entry', () => {
    expect(googleStartHref({ next: '/console/history', admin: false }))
      .toBe('/api/v1/auth/google/start?next=%2Fconsole%2Fhistory&entry=login');
  });

  it('replaces an unsafe next with the admin default', () => {
    expect(googleStartHref({ next: 'https://evil.example', admin: true }))
      .toBe('/api/v1/auth/google/start?next=%2Fadmin&entry=admin');
  });
});
