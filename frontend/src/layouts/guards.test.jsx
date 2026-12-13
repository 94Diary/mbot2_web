import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { RequireConsole, RequirePerm } from './guards.jsx';

const auth = vi.hoisted(() => ({ current: null }));
vi.mock('../lib/auth.jsx', () => ({ useAuth: () => auth.current }));
vi.mock('../lib/useSite.js', () => ({ useSite: () => ({ site: { maintenance: false } }) }));

function WelcomeProbe() {
  const location = useLocation();
  return <output data-testid="from">{location.state?.from}</output>;
}

function LoginProbe() {
  const location = useLocation();
  return <p>หน้าเข้าสู่ระบบ{location.state?.trialExpired ? ' หมดเวลา' : ''}</p>;
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<RequirePerm perm="console.view" />}>
          <Route path="/console/history" element={<p>ประวัติ</p>} />
        </Route>
 <Route element={<RequireConsole />}>
          <Route path="/console/team" element={<p>คอนโซล</p>} />
        </Route>
        <Route path="/welcome" element={<WelcomeProbe />} />
        <Route path="/login" element={<LoginProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function member(extra) {
  return {
    loading: false,
    user: { id: 'u1', email: 'nok@example.com', display_name: 'nok', ...extra },
    can: (perm) => perm === 'console.view',
  };
}

beforeEach(() => { auth.current = member({ needs_display_name: false }); });

describe('RequirePerm and the display-name step', () => {
  it('member without a name is sent to /welcome', () => {
    auth.current = member({ needs_display_name: true });
    renderAt('/console/history?x=1');
    expect(screen.getByTestId('from').textContent).toBe('/console/history?x=1');
    expect(screen.queryByText('ประวัติ')).toBeNull();
  });

  it('existing member is not redirected', () => {
    renderAt('/console/history');
    expect(screen.getByText('ประวัติ')).toBeTruthy();
  });

  it('older backend without the field is not redirected', () => {
    auth.current = member({});
    renderAt('/console/history');
    expect(screen.getByText('ประวัติ')).toBeTruthy();
  });

  it('guest still goes to /login first', () => {
    auth.current = { loading: false, user: null, can: () => false };
    renderAt('/console/history');
    expect(screen.getByText('หน้าเข้าสู่ระบบ')).toBeTruthy();
  });
});

describe('RequireConsole', () => {
  it('lets a guest in', () => {
    auth.current = { loading: false, user: null, isTrial: true, can: () => false };
    renderAt('/console/team');
    expect(screen.getByText('คอนโซล')).toBeTruthy();
  });
  it('sends anonymous to /login', () => {
    auth.current = { loading: false, user: null, isTrial: false, can: () => false };
    renderAt('/console/team');
    expect(screen.getByText('หน้าเข้าสู่ระบบ')).toBeTruthy();
  });
  it('sends an expired guest to /login with trialExpired state', () => {
    auth.current = { loading: false, user: null, isTrial: false, trialExpired: true, can: () => false };
    renderAt('/console/team');
    expect(screen.getByText('หน้าเข้าสู่ระบบ หมดเวลา')).toBeTruthy();
  });
  it('lets a member with console.view in', () => {
    renderAt('/console/team');
    expect(screen.getByText('คอนโซล')).toBeTruthy();
  });
});
