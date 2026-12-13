import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SystemClips } from '../../features/console/SystemClips.jsx';
import { Demo } from './Demo.jsx';

const mocks = vi.hoisted(() => ({ registration: 'open' }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => ({ isTrial: true }) }));
vi.mock('../../lib/useSite.js', () => ({ useSite: () => ({ site: { registration: mocks.registration } }) }));

const show = () => render(<MemoryRouter initialEntries={[{ pathname: '/console/demo', state: { count: 2, world: 'Map1_Walled' } }]}><Demo /></MemoryRouter>);
afterEach(() => { mocks.registration = 'open'; vi.unstubAllGlobals(); });

describe('Demo', () => {
  it('says it is a demo', () => {
    show();
    expect(screen.getByText('เดโม · ไม่ได้รันซิมจริง')).toBeTruthy();
    expect(screen.getByText('นี่คือสิ่งที่จะเกิดขึ้นเมื่อคุณรันจริง')).toBeTruthy();
    expect(screen.getByText(/หุ่น 2 ตัว/)).toBeTruthy();
  });
  it('shows text when the clip file is missing', () => {
    const { container } = show();
    fireEvent.error(container.querySelector('video'));
    expect(screen.getByText('ยังไม่มีคลิป “รันซิมจนหุ่นเริ่มวิ่ง”')).toBeTruthy();
  });
  it('hides sign-up when registration is closed', () => {
    mocks.registration = 'closed';
    show();
    expect(screen.queryByText('สมัครสมาชิก')).toBeNull();
    expect(screen.getByText('ตอนนี้ปิดรับสมัครชั่วคราว')).toBeTruthy();
  });
  it('does not autoplay under reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const { container } = show();
    expect(container.querySelector('video').autoplay).toBe(false);
  });
});

describe('SystemClips', () => {
  it('loads no video until a clip is opened', () => {
    const { container } = render(<SystemClips />);
    expect(container.querySelector('video')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /เปิดคลิป: ดูแผนที่และ log/ }));
    const video = container.querySelector('video');
    expect(video.getAttribute('src')).toBe('/tour/control.mp4');
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.playsInline).toBe(true);
  });
});
