import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ActivityCard } from './ActivityCard.jsx';

const perms = vi.hoisted(() => ({ can: () => true }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => ({ can: (p) => perms.can(p) }) }));

const group = (items, total = items.length) => ({ total, link: '/admin/audit?group=x', items });
const row = (extra) => ({ id: 1, at: '2026-12-13T03:12:00.000Z', first_at: '2026-12-13T03:12:00.000Z', label: 'ระงับบัญชี', summary: 'ระงับ นก', actor_name: 'ดั๊ก', count: 1, failed: false, ...extra });
const ACT = {
  all: { ...group([row()], 1234), link: '/admin/audit?group=important' },
  security: { ...group([row({ id: 2, label: 'เข้าสู่ระบบไม่สำเร็จ', summary: 'เข้าสู่ระบบไม่สำเร็จ 5 ครั้ง · บัญชี so•••@gmail.com', actor_name: null, count: 5, failed: true, first_at: '2026-12-13T01:00:00.000Z' })], 33), link: '/admin/audit?group=security' },
  users: group([]), system: group([]),
};
const FAILED = { current: 31, previous: 12, last_24h: 23, threshold_24h: 20 };
const show = (activity = ACT, failed = FAILED) => render(<MemoryRouter><ActivityCard activity={activity} failedLogins={failed} note="ใน 7 วันที่ผ่านมา" /></MemoryRouter>);

describe('ActivityCard', () => {
  it('shows the security summary and the 24h warning', () => {
    show();
    expect(screen.getByText(/เข้าสู่ระบบไม่สำเร็จ 31 ครั้งในช่วงนี้ · ▲ 158% จากช่วงก่อน/)).toBeTruthy();
    expect(screen.getByText('มากผิดปกติใน 24 ชม.')).toBeTruthy();
  });
  it('switches tabs by click and arrows, with the matching see-all link', async () => {
    const user = userEvent.setup();
    show();
    expect(screen.getByText('ดูทั้งหมด (1,234)').getAttribute('href')).toBe('/admin/audit?group=important');
    await user.click(screen.getByRole('tab', { name: 'ความปลอดภัย' }));
    expect(screen.getByText('ดูทั้งหมด (33)').getAttribute('href')).toBe('/admin/audit?group=security');
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'ผู้ใช้' }).getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'ทั้งหมด' }).getAttribute('aria-selected')).toBe('true');
  });
  it('shows the range of a collapsed row', () => {
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'ความปลอดภัย' }));
    expect(screen.getByText(/ถึง/)).toBeTruthy();
    expect(screen.getByText('เข้าสู่ระบบไม่สำเร็จ 5 ครั้ง · บัญชี so•••@gmail.com')).toBeTruthy();
  });
  it('shows the empty text of each tab and no link', () => {
    show();
    const cases = [['ผู้ใช้', 'ไม่มีความเคลื่อนไหวของผู้ใช้ในช่วงนี้'], ['ระบบ', 'ไม่มีการเปลี่ยนแปลงระบบในช่วงนี้']];
    for (const [tab, text] of cases) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      expect(screen.getByText(text)).toBeTruthy();
      expect(screen.queryByText(/ดูทั้งหมด/)).toBeNull();
    }
  });
  it('shows the empty text of the all tab', () => {
    show({ ...ACT, all: group([]) });
    expect(screen.getByText('ยังไม่มีกิจกรรมสำคัญในช่วงนี้')).toBeTruthy();
  });
  it('hides see-all without audit.view', () => {
    perms.can = () => false;
    show();
    expect(screen.queryByText(/ดูทั้งหมด/)).toBeNull();
    perms.can = () => true;
  });
});
