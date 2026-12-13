import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VisitsPanel } from './VisitsPanel.jsx';

vi.mock('../../lib/api.js', () => ({ api: vi.fn() }));
import { api } from '../../lib/api.js';

const bucket = (key, members, trials, extra = {}) => ({ key, members, trials, weekend: false, before_tracking: false, future: false, ...extra });
const DAY = {
  unit: 'day', at: '2026-12', tracking_since: '2026-12-05', prev_at: '2026-11', next_at: null, up: { unit: 'month', at: '2026' },
  buckets: [bucket('2026-12-04', 0, 0, { before_tracking: true }), bucket('2026-12-05', 5, 1, { weekend: true }), bucket('2026-12-06', 14, 3, { weekend: true }), bucket('2026-12-07', 20, 4), bucket('2026-12-08', 0, 0, { future: true })],
  summary: { total: 47, counted_days: 3, avg_per_day: 15.7, max: { key: '2026-12-07', total: 24 }, previous: { at: '2026-11', total: 30, avg_per_day: 10 } },
};
const MONTH = {
  unit: 'month', at: '2026', tracking_since: '2026-12-05', prev_at: null, next_at: null, up: { unit: 'year', at: null },
  buckets: [bucket('2026-11', 0, 0, { before_tracking: true }), bucket('2026-12', 39, 8, { counted_days: 9, avg_members: 4.3, avg_trials: 0.9 })],
  summary: { total: 47, counted_days: 9, avg_per_day: 5.2, max: { key: '2026-12', total: 47, avg: 5.2 }, previous: null },
};

beforeEach(() => {
  api.mockReset();
  api.mockImplementation(async (p) => {
    if (p.includes('unit=month')) return MONTH;
    return DAY;
  });
});

describe('VisitsPanel', () => {
  it('loads the default view without params and shows the summary', async () => {
    render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    expect(api.mock.calls[0][0]).toBe('/admin/dashboard/visits');
    expect(screen.getByText(/เฉลี่ย 15.7 คน\/วัน · สูงสุด 24 คน \(7 ธ.ค. 2569\) · ▲ 57% จากเดือนก่อน/)).toBeTruthy();
    expect(screen.getByText('เริ่มนับ 5 ธ.ค. 2569')).toBeTruthy();
    expect(screen.queryByText(/เสาร์/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'วันนี้' })).toBeNull();
    expect(screen.getByRole('link', { name: /ส่งออก CSV กราฟนี้/ }).getAttribute('href')).toBe('/api/v1/admin/dashboard/visits/export.csv?unit=day&at=2026-12');
  });

  it('switches unit and disables arrows from prev_at / next_at', async () => {
    render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    expect(screen.getByRole('button', { name: 'ช่วงก่อนหน้า' }).disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'ช่วงถัดไป' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'เดือน' }));
    await waitFor(() => expect(api.mock.calls.at(-1)[0]).toMatch(/^\/admin\/dashboard\/visits\?unit=month&at=\d{4}$/));
    await screen.findByText(/^ปี 2569$/);
    expect(screen.getByRole('button', { name: 'ช่วงก่อนหน้า' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'วันนี้' })).toBeTruthy();
  });

  it('drills from a month into its days and can go back up', async () => {
    render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    fireEvent.click(screen.getByRole('radio', { name: 'เดือน' }));
    const bar = await screen.findByRole('button', { name: /ธันวาคม 2569: เฉลี่ยวันละ สมาชิก 4.3 คน, guest 0.9 คน/ });
    fireEvent.click(bar);
    await waitFor(() => expect(api.mock.calls.at(-1)[0]).toBe('/admin/dashboard/visits?unit=day&at=2026-12'));
  });

  it('shows details on focus, moves with arrows and drills with Enter', async () => {
    const user = userEvent.setup();
    render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    fireEvent.click(screen.getByRole('radio', { name: 'เดือน' }));
    await screen.findByRole('button', { name: /ธันวาคม 2569: เฉลี่ยวันละ สมาชิก 4.3/ });
    const dec = screen.getByRole('button', { name: /ธันวาคม 2569: เฉลี่ยวันละ สมาชิก 4.3/ });
    act(() => dec.focus());
    expect(screen.getByRole('status').textContent).toContain('ธันวาคม 2569 · เฉลี่ยวันละ สมาชิก 4.3 · guest 0.9 คน');
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement.getAttribute('aria-label')).toBe('พฤศจิกายน 2569: ยังไม่เริ่มนับ');
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(dec);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(api.mock.calls.at(-1)[0]).toBe('/admin/dashboard/visits?unit=day&at=2026-12'));
  });

  it('touch: first tap shows the value, second tap drills', async () => {
    render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    fireEvent.click(screen.getByRole('radio', { name: 'เดือน' }));
    const bar = await screen.findByRole('button', { name: /ธันวาคม 2569: เฉลี่ยวันละ สมาชิก 4.3/ });
    const calls = api.mock.calls.length;
    fireEvent.pointerDown(bar, { pointerType: 'touch' });
    fireEvent.mouseEnter(bar); // เบราว์เซอร์จริงส่ง mouseenter และ focus ก่อน click ของการแตะ
    act(() => bar.focus());
    fireEvent.click(bar);
    expect(api.mock.calls.length).toBe(calls);
    expect(screen.getByRole('button', { name: 'ดูรายวันของเดือนนี้' })).toBeTruthy();
    fireEvent.pointerDown(bar, { pointerType: 'touch' });
    fireEvent.click(bar);
    await waitFor(() => expect(api.mock.calls.at(-1)[0]).toBe('/admin/dashboard/visits?unit=day&at=2026-12'));
  });

  it('describes month and year views as daily averages', async () => {
    render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    fireEvent.click(screen.getByRole('radio', { name: 'เดือน' }));
    await screen.findByText('ค่าเฉลี่ยคนเข้าต่อวันของแต่ละเดือน');
    expect(screen.getByText(/สูงสุด 5.2 คน\/วัน \(ธันวาคม 2569\)/)).toBeTruthy();
  });

  it('frames the current slot, hides future slots and lets the legend spotlight a colour', async () => {
    const { container } = render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    expect(container.querySelectorAll('.vbar.future').length).toBe(1);
    const now = container.querySelector('.vbar.now');
    expect(now.getAttribute('aria-label')).toMatch(/^7 ธ.ค. 2569/);
    expect(screen.getByText('ตัวเลขสีส้ม = วันนี้')).toBeTruthy();
    expect(now.textContent).toContain('วันนี้');
    expect(container.querySelector('.vbar.future .vb')).toBeNull();
    expect(container.querySelectorAll('.vbar.future .tick-n').length).toBe(1);
    const guest = screen.getByRole('button', { name: 'guest', pressed: false });
    fireEvent.click(guest);
    expect(guest.getAttribute('aria-pressed')).toBe('true');
    const bars = now.querySelectorAll('.vb');
    expect(bars[0].style.opacity).toBe('0.25');
    expect(bars[1].style.opacity).toBe('1');
    fireEvent.click(guest);
    expect(bars[0].style.opacity).toBe('1');
  });

  it('keeps two bar slots when one series is zero, none when both are zero', async () => {
    api.mockResolvedValue({ ...DAY, buckets: [bucket('2026-12-05', 5, 0), bucket('2026-12-06', 0, 0), bucket('2026-12-07', 20, 4)] });
    const { container } = render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    const cols = container.querySelectorAll('.vbar');
    expect(cols[0].querySelectorAll('.vb').length).toBe(2);
    expect(cols[0].querySelectorAll('.vb')[1].style.height).toBe('0px');
    expect(cols[1].querySelectorAll('.vb').length).toBe(0);
  });

  it('dims the other bars when one is pressed and clears on empty-area click', async () => {
    const { container } = render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    const all = [...container.querySelectorAll('button.vbar')];
    fireEvent.click(all[1]);
    expect(all[1].querySelector('.bars').style.opacity).toBe('1');
    expect(all[2].querySelector('.bars').style.opacity).toBe('0.35');
    fireEvent.click(container.querySelector('.chart-wrap'));
    expect(all[2].querySelector('.bars').style.opacity).toBe('1');
  });

  it('clears the pick when the same day bar is pressed again, or when clicking elsewhere', async () => {
    const { container } = render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    const all = [...container.querySelectorAll('button.vbar')];
    fireEvent.click(all[1]);
    expect(all[2].querySelector('.bars').style.opacity).toBe('0.35');
    fireEvent.click(all[1]);
    expect(all[2].querySelector('.bars').style.opacity).toBe('1');
    fireEvent.click(all[1]);
    fireEvent.click(document.body);
    expect(all[2].querySelector('.bars').style.opacity).toBe('1');
  });

  it('goes up and back to today', async () => {
    render(<VisitsPanel />);
    await screen.findByText('ธันวาคม 2569');
    fireEvent.click(screen.getByRole('button', { name: 'ขึ้นไปดูรายเดือน' }));
    await waitFor(() => expect(api.mock.calls.at(-1)[0]).toBe('/admin/dashboard/visits?unit=month&at=2026'));
    fireEvent.click(await screen.findByRole('button', { name: 'วันนี้' }));
    await waitFor(() => expect(api.mock.calls.at(-1)[0]).toBe('/admin/dashboard/visits'));
  });

  it('shows the empty text when nothing has been tracked', async () => {
    api.mockResolvedValue({ ...DAY, tracking_since: null });
    render(<VisitsPanel />);
    await screen.findByText('ยังไม่มีข้อมูลคนเข้า ระบบเริ่มนับหลังอัปเดตนี้');
  });

  it('shows an error with retry', async () => {
    api.mockRejectedValue(Object.assign(new Error('ล้มเหลว'), { status: 500 }));
    render(<VisitsPanel />);
    await screen.findByText('ล้มเหลว');
    expect(screen.getByRole('button', { name: /ลองใหม่/ })).toBeTruthy();
  });
});
