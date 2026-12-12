import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Account, Login, Register, Welcome } from './Auth.jsx';

// ของปลอมของ lib/: ไม่มี backend ในเทส
const auth = vi.hoisted(() => ({ current: null }));
const site = vi.hoisted(() => ({ current: null }));
const toast = vi.hoisted(() => ({ fn: null }));
vi.mock('../lib/auth.jsx', () => ({ useAuth: () => auth.current }));
vi.mock('../lib/useSite.js', () => ({ useSite: () => ({ site: site.current }) }));
vi.mock('../lib/toast.jsx', () => ({ useToast: () => toast.fn }));

const FAILED = 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง';

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function renderAt(path, state) {
  return render(
    <MemoryRouter initialEntries={[state ? { pathname: path, state } : path]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/admin/login" element={<Login admin />} />
        <Route path="/register" element={<Register />} />
        <Route path="/account" element={<Account />} />
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/console" element={<p>คอนโซล</p>} />
        <Route path="/console/history" element={<p>ประวัติภารกิจ</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  auth.current = {
    user: null, expired: false, isAdmin: false,
    loading: false, login: vi.fn(), logout: vi.fn(), completeSignup: vi.fn(),
    saveProfile: vi.fn(async ({ display_name }) => ({ ...auth.current.user, display_name, needs_display_name: false })),
  };
  site.current = { title: 'mBot2 Maze Ops', registration: 'open', maintenance: false, google_login: false, email_signup: true };
  toast.fn = vi.fn();
});

describe('register (email sign-up, docs/api.md › สมัครด้วยอีเมล)', () => {
  it('starts at the email step without a display-name field', () => {
    renderAt('/register');
    expect(screen.getByText('ขั้นที่ 1 จาก 3 · กรอกอีเมล')).toBeTruthy();
    expect(screen.getByLabelText('อีเมล')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ส่งรหัสยืนยัน' })).toBeTruthy();
    expect(screen.queryByLabelText('ชื่อที่แสดง')).toBeNull();
    expect(screen.queryByLabelText('รหัสผ่าน', { selector: 'input' })).toBeNull();
  });

  it('email_signup: false shows the message and Google instead of the email form', () => {
    site.current.email_signup = false;
    site.current.google_login = true;
    renderAt('/register');
    expect(screen.getByText('ตอนนี้สมัครด้วยอีเมลไม่ได้')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'สมัครด้วย Google' })).toBeTruthy();
    expect(screen.queryByLabelText('อีเมล')).toBeNull();
    expect(screen.queryByLabelText('ชื่อที่แสดง')).toBeNull();
    expect(screen.queryByText('หรือใช้อีเมล')).toBeNull();
  });

  it('email_signup: false without Google points to the contact page', () => {
    site.current.email_signup = false;
    renderAt('/register');
    expect(screen.getByRole('link', { name: 'ติดต่อผู้ดูแล' }).getAttribute('href')).toBe('/contact');
    expect(screen.queryByLabelText('อีเมล')).toBeNull();
  });

  it('a signed-in account without a name goes to /welcome', () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true };
    renderAt('/register');
    expect(screen.getByTestId('where').textContent).toBe('/welcome');
  });
});

describe('welcome (ตั้งชื่อที่แสดง)', () => {
  it('welcome prefills and saves, then returns to where the member was going', async () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true };
    const user = userEvent.setup();
    renderAt('/welcome', { from: '/console/history' });
    const input = screen.getByLabelText('ชื่อที่แสดง');
    expect(input.value).toBe('nok');
    expect(screen.getByText('3/40')).toBeTruthy();
    expect(screen.getByText('ใช้ได้เฉพาะตัวอักษรและตัวเลข เว้นวรรคได้')).toBeTruthy();
    expect(input.hasAttribute('maxlength')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }));
    expect(auth.current.saveProfile).toHaveBeenCalledWith({ display_name: 'nok' });
    expect(await screen.findByText('ประวัติภารกิจ')).toBeTruthy();
  });

  it('blocks an empty name before calling the API', async () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true };
    const user = userEvent.setup();
    renderAt('/welcome');
    await user.clear(screen.getByLabelText('ชื่อที่แสดง'));
    await user.click(screen.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }));
    expect(screen.getByText('ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว')).toBeTruthy();
    expect(auth.current.saveProfile).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText('ชื่อที่แสดง'));
  });

  it('shows the rule error for emoji without stripping what the member typed', async () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true };
    const user = userEvent.setup();
    renderAt('/welcome');
    const input = screen.getByLabelText('ชื่อที่แสดง');
    await user.clear(input);
    await user.type(input, 'นก😀');
    expect(input.value).toBe('นก😀');
    await user.click(screen.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }));
    expect(screen.getByText('ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว').id).toBe(input.getAttribute('aria-describedby'));
    expect(auth.current.saveProfile).not.toHaveBeenCalled();
    expect(input.value).toBe('นก😀');
  });

  it('sends the trimmed, collapsed Thai name', async () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true };
    const user = userEvent.setup();
    renderAt('/welcome');
    const input = screen.getByLabelText('ชื่อที่แสดง');
    await user.clear(input);
    await user.type(input, '  สมชาย    ใจดี ');
    expect(screen.getByText('10/40')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }));
    expect(auth.current.saveProfile).toHaveBeenCalledWith({ display_name: 'สมชาย ใจดี' });
  });

  it('counts code points, not UTF-16 units, for long names', async () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true };
    const user = userEvent.setup();
    renderAt('/welcome');
    const input = screen.getByLabelText('ชื่อที่แสดง');
    await user.clear(input);
    await user.type(input, '𠀀'.repeat(40)); // อักษรจีนนอก BMP: 40 code point = 80 UTF-16 unit
    expect(input.value).toBe('𠀀'.repeat(40));
    expect(screen.getByText('40/40')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }));
    expect(auth.current.saveProfile).toHaveBeenCalledWith({ display_name: '𠀀'.repeat(40) });
  });

  it('shows the API field error under the field', async () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true };
    auth.current.saveProfile = vi.fn().mockRejectedValue(Object.assign(new Error('ข้อมูลไม่ถูกต้อง'), {
      code: 'VALIDATION', fields: { display_name: 'ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว' },
    }));
    const user = userEvent.setup();
    renderAt('/welcome');
    await user.click(screen.getByRole('button', { name: 'บันทึกและเริ่มใช้งาน' }));
    expect(await screen.findByText('ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว')).toBeTruthy();
  });

  it('welcome redirects away when name already set', () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'นก', needs_display_name: false };
    renderAt('/welcome', { from: '/console/history' });
    expect(screen.getByText('ประวัติภารกิจ')).toBeTruthy();
  });

  it('ignores an unsafe from and falls back to /console', () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'นก', needs_display_name: false };
    renderAt('/welcome', { from: '//evil.example' });
    expect(screen.getByText('คอนโซล')).toBeTruthy();
  });

  it('welcome requires login', () => {
    renderAt('/welcome');
    expect(screen.getByTestId('where').textContent).toBe('/login');
  });
});

describe('Google button follows site.google_login', () => {
  it('links to the start endpoint from /login', () => {
    site.current.google_login = true;
    renderAt('/login');
    expect(screen.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' }).getAttribute('href'))
      .toBe('/api/v1/auth/google/start?next=%2Fconsole&entry=login');
  });

  it('uses entry=admin on the admin login', () => {
    site.current.google_login = true;
    renderAt('/admin/login');
    expect(screen.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' }).getAttribute('href'))
      .toBe('/api/v1/auth/google/start?next=%2Fadmin&entry=admin');
  });

  it('says "สมัครด้วย Google" on the register page', () => {
    site.current.google_login = true;
    renderAt('/register');
    expect(screen.getByRole('link', { name: 'สมัครด้วย Google' }).getAttribute('href'))
      .toBe('/api/v1/auth/google/start?next=%2Fconsole&entry=login');
  });

  it('is hidden when Google is not configured', () => {
    site.current.google_login = false;
    renderAt('/login');
    expect(screen.queryByRole('link', { name: 'เข้าสู่ระบบด้วย Google' })).toBeNull();
    expect(screen.queryByText('หรือใช้อีเมล')).toBeNull();
  });

  it('shows a busy state after the click', async () => {
    site.current.google_login = true;
    renderAt('/login');
    const link = screen.getByRole('link', { name: 'เข้าสู่ระบบด้วย Google' });
    link.addEventListener('click', (event) => event.preventDefault()); // jsdom ไม่เปลี่ยนหน้าจริง
    await userEvent.click(link);
    expect(link.getAttribute('aria-busy')).toBe('true');
  });
});

describe('login shows the message for ?error= and never the raw value', () => {
  it('maps a known code and removes it from the URL', async () => {
    renderAt('/login?error=SUSPENDED');
    expect(screen.getByText('บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล')).toBeTruthy();
    expect(await screen.findByText('/login')).toBeTruthy();
  });

  it('falls back to GOOGLE_FAILED for an unknown or crafted code', () => {
    renderAt('/login?error=%3Cb%3Ex');
    expect(screen.getByText(FAILED)).toBeTruthy();
    expect(screen.queryByText('<b>x', { exact: false })).toBeNull();
    expect(document.body.innerHTML).not.toContain('<b>x');
  });

  it.each(['__proto__', 'toString'])('treats %s as GOOGLE_FAILED', (code) => {
    renderAt(`/admin/login?error=${code}`);
    expect(screen.getByText(FAILED)).toBeTruthy();
  });

  it('validates the email before calling the API', async () => {
    const user = userEvent.setup();
    renderAt('/login');
    await user.type(screen.getByLabelText('อีเมล'), 'nok@');
    await user.type(screen.getByLabelText('รหัสผ่าน', { selector: 'input' }), 'x');
    await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบ' }));
    expect(screen.getByText(/^อีเมลไม่ถูกต้อง/)).toBeTruthy();
    expect(auth.current.login).not.toHaveBeenCalled();
  });
});

describe('register link and page follow registration mode', () => {
  it('closed: register page says so without mentioning invites, and login has no register link', () => {
    site.current.registration = 'closed';
    const { unmount } = renderAt('/register');
    expect(screen.getByRole('heading', { name: 'ปิดรับสมัครชั่วคราว' })).toBeTruthy();
    expect(document.body.textContent).not.toContain('รหัสเชิญ');
    expect(screen.queryByLabelText('รหัสผ่าน', { selector: 'input' })).toBeNull();
    unmount();

    renderAt('/login');
    expect(screen.queryByRole('link', { name: 'สมัครสมาชิก' })).toBeNull();
  });

  it('open: login links to /register', () => {
    renderAt('/login');
    expect(screen.getByRole('link', { name: 'สมัครสมาชิก' }).getAttribute('href')).toBe('/register');
  });
});

describe('account', () => {
  it('account edits the display name', async () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'นก', has_password: true, needs_display_name: false };
    const user = userEvent.setup();
    renderAt('/account');
    expect(screen.getByText('nok@example.com')).toBeTruthy();
    const input = screen.getByLabelText('ชื่อที่แสดง');
    expect(input.value).toBe('นก');
    await user.clear(input);
    await user.type(input, '  นกน้อย ');
    await user.click(screen.getByRole('button', { name: 'บันทึกชื่อ' }));
    expect(auth.current.saveProfile).toHaveBeenCalledWith({ display_name: 'นกน้อย' });
    expect(toast.fn).toHaveBeenCalledWith('บันทึกชื่อแล้ว');
  });

  it('has_password: false keeps the name form and shows the Google note instead of the password form', () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'นก', has_password: false };
    renderAt('/account');
    expect(screen.getByLabelText('ชื่อที่แสดง')).toBeTruthy();
    expect(screen.queryByLabelText('รหัสผ่านปัจจุบัน', { selector: 'input' })).toBeNull();
    expect(screen.getByText('บัญชีนี้เข้าสู่ระบบด้วย Google จึงไม่มีรหัสผ่านให้เปลี่ยน')).toBeTruthy();
  });

  it('has_password: true shows the form with the 8-character hint', () => {
    auth.current.user = { id: 'u1', email: 'nok@example.com', display_name: 'นก', has_password: true };
    renderAt('/account');
    expect(screen.getByLabelText('รหัสผ่านปัจจุบัน', { selector: 'input' })).toBeTruthy();
    expect(screen.getByText('อย่างน้อย 8 ตัวอักษร')).toBeTruthy();
  });
});
