import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, onApiError } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, permissions: [] });

  const version = useRef(0);
  const pending = useRef(null);

  const update = useCallback((me, expired = false) => {
    version.current++;
    setState({ loading: false, user: me.user, permissions: me.permissions, expired });
  }, []);

  const refresh = useCallback(() => {
    const checkedVersion = version.current;
    if (pending.current?.version === checkedVersion) return pending.current.request;

    const request = api('/me').then((me) => {
      if (checkedVersion !== version.current) return;
      setState((previous) => ({
        loading: false,
        user: me.user,
        permissions: me.permissions,
        expired: !me.user && Boolean(previous.user || previous.expired),
      }));
    }).catch(() => {
      if (checkedVersion === version.current) {
        setState((previous) => ({ ...previous, loading: false }));
      }
    }).finally(() => {
      if (pending.current?.request === request) pending.current = null;
    });
    pending.current = { version: checkedVersion, request };
    return request;
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!state.user) return undefined;
    const unsubscribe = onApiError((error, path) => {
      if (error.code === 'UNAUTHENTICATED' ||
          (error.status === 403 && path.startsWith('/admin/'))) refresh();
    });
    window.addEventListener('focus', refresh);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refresh);
    };
  }, [state.user, refresh]);

  const value = useMemo(() => ({
    ...state,
    can: (key) => state.permissions.includes(key),
    isAdmin: state.permissions.includes('admin.access'),
    async login(email, password) {
      const me = await api('/auth/login', { method: 'POST', body: { email, password } });
      update(me);
      return me.user;
    },
    async register(body) {
      const me = await api('/auth/register', { method: 'POST', body });
      update(me);
      return me.user;
    },
    async logout() {
      await api('/auth/logout', { method: 'POST' });
      update({ user: null, permissions: [] });
    },
    refresh,
  }), [state, refresh, update]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

export const ROLE_LABEL = { member: 'สมาชิก', admin: 'ผู้ดูแล', owner: 'เจ้าของระบบ', guest: 'ผู้เยี่ยมชม' };

export function roleOf(user) {
  if (!user) return 'guest';
  if (user.role === 'admin') return user.is_owner ? 'owner' : 'admin';
  return 'member';
}
