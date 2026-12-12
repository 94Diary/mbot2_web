import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { EmailSignup } from './EmailSignup.jsx';

// ของปลอมของ lib/: ไม่มี backend ในเทส (docs/api.md › สมัครด้วยอีเมล)
const mocks = vi.hoisted(() => ({ api: vi.fn(), completeSignup: vi.fn() }));
vi.mock('../../lib/api.js', () => ({ api: mocks.api }));
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => ({ completeSignup: mocks.completeSignup }) }));

const TOKEN = 'tok-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const SENT = { email: 'nok@example.com', expires_in_s: 600, resend_after_s: 60 };

function apiError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, fields: null, detail: { code, message }, ...extra });
}

/** api ปลอมที่ตอบตาม path · ค่าที่เป็น Error จะถูก reject */
function routeApi(table) {
  mocks.api.mockImplementation(async (path) => {
    const answer = table[path];
    const value = typeof answer === 'function' ? answer() : answer;
    if (value instanceof Error) throw value;
    return value;
  });
}

function setup({ fake = false } = {}) {
  const onDone = vi.fn();
  const user = userEvent.setup(fake ? { advanceTimers: vi.advanceTimersByTime } : undefined);
  render(<MemoryRouter><EmailSignup onDone={onDone} /></MemoryRouter>);
  return { user, onDone };
}

async function toCodeStep(user) {
  await user.type(screen.getByLabelText('อีเมล'), 'Nok@Example.com');
  await user.click(screen.getByRole('button', { name: 'ส่งรหัสยืนยัน' }));
  await screen.findByText(/ขั้นที่ 2 จาก 3/);
}

async function toPasswordStep(user) {
  await toCodeStep(user);
  await user.type(screen.getByLabelText('รหัสยืนยัน 6 หลัก'), '048213');
  await user.click(screen.getByRole('button', { name: 'ยืนยันรหัส' }));
  await screen.findByText(/ขั้นที่ 3 จาก 3/);
}

beforeEach(() => {
  mocks.api.mockReset();
  mocks.completeSignup.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  routeApi({
    '/auth/signup/send-code': SENT,
    '/auth/signup/verify-code': { signup_token: TOKEN, expires_at: '2026-12-12T08:45:00.000Z' },
  });
});

afterEach(() => vi.useRealTimers());

describe('EmailSignup', () => {
  it('step 1 sends the code', async () => {
    const { user } = setup();
    expect(screen.getByText('ขั้นที่ 1 จาก 3 · กรอกอีเมล')).toBeTruthy();
    await toCodeStep(user);
    expect(mocks.api).toHaveBeenCalledWith('/auth/signup/send-code', { method: 'POST', body: { email: 'Nok@Example.com' } });
    expect(screen.getByText('nok@example.com')).toBeTruthy();
    expect(screen.getByText(/รหัสใช้ได้ 10 นาที/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('รหัสยืนยัน 6 หลัก'));
  });

  it('invalid email is not sent', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('อีเมล'), 'ford@');
    await user.click(screen.getByRole('button', { name: 'ส่งรหัสยืนยัน' }));
    expect(mocks.api).not.toHaveBeenCalled();
    expect(screen.getByText(/^อีเมลไม่ถูกต้อง/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('อีเมล'));
  });

  it('resend is disabled for 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user } = setup({ fake: true });
    await toCodeStep(user);
    const resend = screen.getByRole('button', { name: 'ส่งรหัสอีกครั้ง' });
    expect(resend.disabled).toBe(true);
    expect(screen.getByText('ส่งอีกครั้งได้ใน 60 วินาที')).toBeTruthy();
    for (let i = 0; i < 60; i++) await act(async () => { vi.advanceTimersByTime(1000); });
    expect(screen.getByRole('button', { name: 'ส่งรหัสอีกครั้ง' }).disabled).toBe(false);
    expect(screen.queryByText(/ส่งอีกครั้งได้ใน/)).toBeNull();
  });

  it('wrong code shows attempts left under the field', async () => {
    const message = 'รหัสไม่ถูกต้อง เหลือโอกาสอีก 4 ครั้ง';
    routeApi({
      '/auth/signup/send-code': SENT,
      '/auth/signup/verify-code': apiError('INVALID_CODE', message, { fields: { code: message } }),
    });
    const { user } = setup();
    await toCodeStep(user);
    await user.type(screen.getByLabelText('รหัสยืนยัน 6 หลัก'), '111111');
    await user.click(screen.getByRole('button', { name: 'ยืนยันรหัส' }));
    const input = screen.getByLabelText('รหัสยืนยัน 6 หลัก');
    expect((await screen.findByText(message)).id).toBe(input.getAttribute('aria-describedby'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('CODE_ATTEMPTS_EXCEEDED shows notice and keeps resend', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const message = 'ใส่รหัสผิดครบ 5 ครั้งแล้ว กดส่งรหัสอีกครั้ง';
    routeApi({
      '/auth/signup/send-code': SENT,
      '/auth/signup/verify-code': apiError('CODE_ATTEMPTS_EXCEEDED', message),
    });
    const { user } = setup({ fake: true });
    await toCodeStep(user);
    for (let i = 0; i < 60; i++) await act(async () => { vi.advanceTimersByTime(1000); });
    await user.type(screen.getByLabelText('รหัสยืนยัน 6 หลัก'), '111111');
    await user.click(screen.getByRole('button', { name: 'ยืนยันรหัส' }));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(screen.getByRole('button', { name: 'ยืนยันรหัส' }).disabled).toBe(true);
    const resend = screen.getByRole('button', { name: 'ส่งรหัสอีกครั้ง' });
    expect(resend.disabled).toBe(false);

    await user.click(resend);
    expect(await screen.findByText('ส่งรหัสใหม่แล้ว ใช้รหัสจากอีเมลฉบับล่าสุด')).toBeTruthy();
    expect(mocks.api).toHaveBeenLastCalledWith('/auth/signup/send-code', { method: 'POST', body: { email: 'nok@example.com' } });
    expect(screen.getByRole('button', { name: 'ยืนยันรหัส' }).disabled).toBe(false);
  });

  it('RESEND_TOO_SOON on step 1 goes to the code step with the countdown', async () => {
    routeApi({
      '/auth/signup/send-code': apiError('RESEND_TOO_SOON', 'ขอรหัสใหม่ได้อีกครั้งใน 42 วินาที', {
        retryAfter: 42, detail: { code: 'RESEND_TOO_SOON', retry_after_s: 42 },
      }),
    });
    const { user } = setup();
    await toCodeStep(user);
    expect(screen.getByText('ส่งอีกครั้งได้ใน 42 วินาที')).toBeTruthy();
    expect(screen.getByText('nok@example.com')).toBeTruthy();
  });

  it('password step blocks mismatched confirm', async () => {
    const { user } = setup();
    await toPasswordStep(user);
    expect(document.activeElement).toBe(screen.getByLabelText('รหัสผ่าน', { selector: 'input' }));
    await user.type(screen.getByLabelText('รหัสผ่าน', { selector: 'input' }), 'abcdefgh');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่าน', { selector: 'input' }), 'abcdefgx');
    await user.click(screen.getByRole('button', { name: 'สร้างบัญชี' }));
    expect(screen.getByText('รหัสผ่านทั้งสองช่องไม่ตรงกัน')).toBeTruthy();
    expect(mocks.completeSignup).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText('ยืนยันรหัสผ่าน', { selector: 'input' }));
  });

  it('complete calls onDone', async () => {
    const created = { id: 'u1', email: 'nok@example.com', needs_display_name: true };
    mocks.completeSignup.mockResolvedValue(created);
    const { user, onDone } = setup();
    await toPasswordStep(user);
    expect(mocks.api).toHaveBeenCalledWith('/auth/signup/verify-code', { method: 'POST', body: { email: 'nok@example.com', code: '048213' } });
    await user.type(screen.getByLabelText('รหัสผ่าน', { selector: 'input' }), 'maze-runner-8');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่าน', { selector: 'input' }), 'maze-runner-8');
    await user.click(screen.getByRole('button', { name: 'สร้างบัญชี' }));
    expect(mocks.completeSignup).toHaveBeenCalledWith({ signup_token: TOKEN, password: 'maze-runner-8' });
    expect(onDone).toHaveBeenCalledWith(created);
  });

  it('SIGNUP_TOKEN_INVALID returns to step 1', async () => {
    mocks.completeSignup.mockRejectedValue(apiError('SIGNUP_TOKEN_INVALID', 'ขั้นตอนสมัครหมดอายุ เริ่มใหม่อีกครั้ง'));
    const { user, onDone } = setup();
    await toPasswordStep(user);
    await user.type(screen.getByLabelText('รหัสผ่าน', { selector: 'input' }), 'maze-runner-8');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่าน', { selector: 'input' }), 'maze-runner-8');
    await user.click(screen.getByRole('button', { name: 'สร้างบัญชี' }));
    expect(await screen.findByText('ขั้นที่ 1 จาก 3 · กรอกอีเมล')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('ขั้นตอนสมัครหมดอายุ เริ่มใหม่อีกครั้ง');
    expect(screen.getByLabelText('อีเมล').value).toBe('Nok@Example.com');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('EMAIL_TAKEN links to the login page', async () => {
    mocks.completeSignup.mockRejectedValue(apiError('EMAIL_TAKEN', 'อีเมลนี้มีบัญชีแล้ว ไปที่หน้าเข้าสู่ระบบ'));
    const { user } = setup();
    await toPasswordStep(user);
    await user.type(screen.getByLabelText('รหัสผ่าน', { selector: 'input' }), 'maze-runner-8');
    await user.type(screen.getByLabelText('ยืนยันรหัสผ่าน', { selector: 'input' }), 'maze-runner-8');
    await user.click(screen.getByRole('button', { name: 'สร้างบัญชี' }));
    expect((await screen.findByRole('link', { name: 'ไปหน้าเข้าสู่ระบบ' })).getAttribute('href')).toBe('/login');
    expect(screen.getByRole('button', { name: 'สร้างบัญชี' }).disabled).toBe(true);
  });

  it('token never touches storage or the URL', async () => {
    const { user } = setup();
    await toPasswordStep(user);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(window.location.href).not.toContain('tok-');
    expect(document.body.innerHTML).not.toContain(TOKEN);
  });

  it('change email goes back to step 1 with the address kept', async () => {
    const { user } = setup();
    await toCodeStep(user);
    await user.click(screen.getByRole('button', { name: 'เปลี่ยนอีเมล' }));
    expect(screen.getByText('ขั้นที่ 1 จาก 3 · กรอกอีเมล')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('อีเมล'));
  });
});
