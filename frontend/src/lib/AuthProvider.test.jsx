import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider } from './AuthProvider.jsx';
import { useAuth } from './auth.jsx';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('./api.js', () => ({ api: mocks.api, onApiError: () => () => {} }));

const NEW_USER = { id: 'u1', email: 'nok@example.com', display_name: 'nok', needs_display_name: true, email_verified: true };
const probe = { current: null };
function Probe() {
  const value = useAuth();
  useEffect(() => { probe.current = value; });
  return <output data-testid="name">{value.user ? `${value.user.display_name}:${value.user.needs_display_name}` : 'guest'}</output>;
}

beforeEach(() => {
  mocks.api.mockReset();
  mocks.api.mockImplementation(async (path, options) => {
    if (path === '/me' && !options) return { user: null, permissions: [] };
    if (path === '/auth/trial') return { user: null, permissions: [], trial: { expires_at: new Date(Date.now() + 1000).toISOString() } };
    if (path === '/auth/signup/complete') return { user: NEW_USER, permissions: ['console.view'] };
    if (path === '/me' && options.method === 'PATCH') {
      return { user: { ...NEW_USER, display_name: options.body.display_name, needs_display_name: false }, permissions: ['console.view'] };
    }
    throw new Error(`unexpected ${path}`);
  });
});

describe('AuthProvider', () => {
  it('completeSignup posts the token once and signs the user in', async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(probe.current.loading).toBe(false));
    let user;
    await act(async () => { user = await probe.current.completeSignup({ signup_token: 'tok-1', password: 'maze-runner-8' }); });
    expect(mocks.api).toHaveBeenCalledWith('/auth/signup/complete', { method: 'POST', body: { signup_token: 'tok-1', password: 'maze-runner-8' } });
    expect(user).toEqual(NEW_USER);
    expect(screen.getByTestId('name').textContent).toBe('nok:true');
    expect(probe.current.can('console.view')).toBe(true);
  });

  it('saveProfile patches /me and clears needs_display_name', async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(probe.current.loading).toBe(false));
    await act(async () => { await probe.current.saveProfile({ display_name: 'นกน้อย' }); });
    expect(mocks.api).toHaveBeenCalledWith('/me', { method: 'PATCH', body: { display_name: 'นกน้อย' } });
    expect(screen.getByTestId('name').textContent).toBe('นกน้อย:false');
  });

  it('no longer offers the retired register call', async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(probe.current.loading).toBe(false));
    expect(probe.current.register).toBeUndefined();
  });

  it('startTrial stores the guest session', async () => {
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(probe.current.loading).toBe(false));
    await act(async () => { await probe.current.startTrial(); });
    expect(mocks.api).toHaveBeenCalledWith('/auth/trial', { method: 'POST', body: {} });
    expect(probe.current.isTrial).toBe(true);
    expect(probe.current.trial.expires_at).toBeTruthy();
  });

  it('expiry refreshes /me and flags trialExpired', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      render(<AuthProvider><Probe /></AuthProvider>);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await probe.current.startTrial(); });
      expect(probe.current.isTrial).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
      expect(probe.current.isTrial).toBe(false);
      expect(probe.current.trialExpired).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('login clears trial', async () => {
    mocks.api.mockImplementation(async (path) => {
      if (path === '/me') return { user: null, permissions: [], trial: { expires_at: new Date(Date.now() + 3600000).toISOString() } };
      if (path === '/auth/login') return { user: NEW_USER, permissions: [] };
      throw new Error(`unexpected ${path}`);
    });
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(probe.current.isTrial).toBe(true));
    await act(async () => { await probe.current.login('a@b.c', 'x'); });
    expect(probe.current.trial).toBeNull();
    expect(probe.current.isTrial).toBe(false);
  });
});
