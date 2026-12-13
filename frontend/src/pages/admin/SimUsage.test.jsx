import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SimUsage } from './SimUsage.jsx';

vi.mock('../../lib/api.js', () => ({
  api: vi.fn(),
  query: (params) => { const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString(); return s ? `?${s}` : ''; },
}));
import { api } from '../../lib/api.js';

const STEPS = [{ key: 'build', people: 6, count: 10 }, { key: 'start', people: 18, count: 95 }, { key: 'save', people: 15, count: 80 }, { key: 'goal', people: 11, count: 52 }];
const ITEM = { user_id: 'u_8f2c', display_name: 'นก', avatar_color: '#3b82f6', builds: 2, starts: 9, saves: 0, goals: 0, last_at: '2026-12-13T04:20:00.000Z' };
const reply = (items, total = items.length) => ({ range: '7d', period: {}, steps: STEPS, items, total, page: 1, page_size: 20 });
function Url() { const l = useLocation(); return <output data-testid="url">{l.pathname}{l.search}</output>; }
const show = (url = '/admin/sim-usage') => render(<MemoryRouter initialEntries={[url]}><SimUsage /><Url /></MemoryRouter>);

beforeEach(() => { api.mockReset(); });

describe('SimUsage', () => {
  it('shows the steps and one row per person with a mission link', async () => {
    api.mockResolvedValue(reply([ITEM, { ...ITEM, user_id: 'u2', display_name: null }]));
    show();
    await screen.findByText('นก');
    expect(screen.getByText('การใช้ซิมรายคน')).toBeTruthy();
    expect(screen.getByText('18 คน')).toBeTruthy();
    expect(screen.getByText('ดูภารกิจ').getAttribute('href')).toBe('/admin/missions?user=u_8f2c');
    expect(screen.getAllByText('ผู้ใช้ที่ลบแล้ว').length).toBe(1);
    expect(screen.getByRole('link', { name: /กลับไปภาพรวม/ }).getAttribute('href')).toBe('/admin');
  });

  it('keeps filters in the URL and sends them to the API', async () => {
    api.mockResolvedValue(reply([ITEM]));
    show();
    await screen.findByText('นก');
    fireEvent.change(screen.getByLabelText('แสดงเฉพาะ'), { target: { value: 'started_no_save' } });
    await waitFor(() => expect(screen.getByTestId('url').textContent).toBe('/admin/sim-usage?filter=started_no_save'));
    await waitFor(() => expect(api.mock.calls.at(-1)[0]).toBe('/admin/sim-usage?range=7d&filter=started_no_save&page=1&page_size=20'));
    fireEvent.click(screen.getByRole('radio', { name: '30 วัน' }));
    await waitFor(() => expect(screen.getByTestId('url').textContent).toContain('range=30d'));
  });

  it('shows the two empty states', async () => {
    api.mockResolvedValue(reply([]));
    show();
    await screen.findByText('ยังไม่มีใครใช้ซิมในช่วงนี้', { selector: 'h3, h2, strong, p, div' });
  });
  it('says nothing matches when a filter is set', async () => {
    api.mockResolvedValue(reply([]));
    show('/admin/sim-usage?filter=saved_no_goal');
    await screen.findByText('ไม่พบรายชื่อที่ตรงกับตัวกรอง');
    expect(screen.getByText('ลองเปลี่ยนตัวกรองหรือช่วงเวลา')).toBeTruthy();
  });
  it('shows an error with retry', async () => {
    api.mockRejectedValue(Object.assign(new Error('ล้มเหลว'), { status: 500 }));
    show();
    await screen.findByText('ล้มเหลว');
    expect(screen.getByRole('button', { name: 'ลองใหม่' })).toBeTruthy();
  });
});
