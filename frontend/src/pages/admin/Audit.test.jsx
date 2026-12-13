import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Audit } from './Audit.jsx';

vi.mock('../../lib/api.js', async (orig) => ({ ...(await orig()), api: vi.fn() }));
import { api } from '../../lib/api.js';

const ITEM = { id: 1, at: '2026-12-13T03:12:00.000Z', actor_name: null, action: 'auth.failed', label: 'เข้าสู่ระบบไม่สำเร็จ', group: 'security', summary: 'เข้าสู่ระบบไม่สำเร็จ (a@b.c)', ip: '1.2.3.4', before: null, after: null };
function Url() { const l = useLocation(); return <output data-testid="url">{l.search}</output>; }
const show = (url) => render(<MemoryRouter initialEntries={[url]}><Audit /><Url /></MemoryRouter>);

beforeEach(() => { api.mockReset(); api.mockResolvedValue({ items: [ITEM], total: 1, page: 1, page_size: 20 }); });

describe('Audit', () => {
  it('reads action, group and from from the URL and sends all three', async () => {
    show('/admin/audit?action=auth.failed&group=security&from=2026-12-06T17:00:00.000Z');
    await screen.findByText('เข้าสู่ระบบไม่สำเร็จ (a@b.c)');
    const url = api.mock.calls[0][0];
    expect(url).toContain('action=auth.failed');
    expect(url).toContain('group=security');
    expect(url).toContain('from=2026-12-06T17%3A00%3A00.000Z');
  });

  it('shows the Thai label and not the raw action', async () => {
    show('/admin/audit');
    await screen.findByText('เข้าสู่ระบบไม่สำเร็จ', { selector: '.pill' });
    expect(document.querySelector('tbody').textContent).not.toContain('auth.failed');
  });

  it('shows a removable "since" chip', async () => {
    show('/admin/audit?from=2026-12-06T17:00:00.000Z');
    await screen.findByText(/ตั้งแต่ 7 ธ.ค. 2569/);
    fireEvent.click(screen.getByRole('button', { name: 'ล้างช่วงเวลา' }));
    await waitFor(() => expect(screen.queryByText(/ตั้งแต่/)).toBeNull());
    expect(screen.getByTestId('url').textContent).not.toContain('from');
  });

  it('has the group select and the new action option', async () => {
    show('/admin/audit');
    await screen.findByLabelText('กลุ่ม');
    expect(screen.getByRole('option', { name: 'ความปลอดภัย' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'เข้าสู่ระบบไม่สำเร็จ' })).toBeTruthy();
  });
});
