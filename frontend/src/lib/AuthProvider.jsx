import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, onApiError } from './api.js';
import { AuthContext } from './auth.jsx';

/**
 * สถานะผู้ใช้ทั้งแอป · ทุกคำตอบที่มี `{ user, permissions }` ผ่าน update() ที่เดียว
 * สมัครสมาชิกมีทางเดียวคือ /auth/signup/* (docs/api.md › สมัครด้วยอีเมล) · /auth/register ปิดถาวรแล้ว
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, permissions: [], trial: null, trialExpired: false });

  const version = useRef(0);
  const pending = useRef(null);

  const update = useCallback((me, expired = false) => {
    version.current++;
    setState({ loading: false, user: me.user, permissions: me.permissions, expired, trial: me.trial ?? null, trialExpired: false });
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
        trial: me.trial ?? null,
        trialExpired: !me.trial && Boolean(previous.trial || previous.trialExpired),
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

  // guest หมดเวลา: ถามเซิร์ฟเวอร์อีกครั้งหลังหมดอายุ 1 วินาที (ไม่มี timer เมื่อไม่ใช่ guest)
  const trialEnd = state.trial?.expires_at;
  useEffect(() => {
    if (!trialEnd) return undefined;
    const wait = Math.max(0, new Date(trialEnd).getTime() - Date.now()) + 1000;
    const id = setTimeout(refresh, wait);
    return () => clearTimeout(id);
  }, [trialEnd, refresh]);

  const value = useMemo(() => ({
    ...state,
    isTrial: !state.user && Boolean(state.trial),
    /** เข้าโหมด guest (POST /auth/trial) · ไม่มีบัญชี ไม่มีสิทธิ์ซิม */
    async startTrial() {
      update(await api('/auth/trial', { method: 'POST', body: {} }));
    },
    async endTrial() {
      await api('/auth/trial', { method: 'DELETE' });
      update({ user: null, permissions: [], trial: null });
    },
    /** จบ/ข้ามทัวร์ (สมาชิก) · POST /me/tour/done */
    async markTourDone() {
      update(await api('/me/tour/done', { method: 'POST' }));
    },
    can: (key) => state.permissions.includes(key),
    isAdmin: state.permissions.includes('admin.access'),
    async login(email, password) {
      const me = await api('/auth/login', { method: 'POST', body: { email, password } });
      update(me);
      return me.user;
    },
    /** ขั้นสุดท้ายของการสมัครด้วยอีเมล · signup_token อยู่ใน state ของหน้าสมัครเท่านั้น ห้ามเก็บที่อื่น */
    async completeSignup({ signup_token, password }) {
      const me = await api('/auth/signup/complete', { method: 'POST', body: { signup_token, password } });
      update(me);
      return me.user;
    },
    /** ตั้งชื่อที่แสดง (PATCH /me) · คำตอบมี needs_display_name: false */
    async saveProfile({ display_name }) {
      const me = await api('/me', { method: 'PATCH', body: { display_name } });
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
