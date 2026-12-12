import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, onApiError } from './api.js';
import { useAuth } from './auth.jsx';

const SiteContext = createContext(null);

/** Public site settings + active announcements + maintenance state for the whole app. */
export function SiteProvider({ children }) {
  const { user } = useAuth();
  const [site, setSite] = useState({ title: 'mBot2 Maze Ops', tagline: '', registration: 'invite', maintenance: false });
  const [announcementState, setAnnouncements] = useState(null);
  const audience = user ? `${user.id}:${user.role}` : 'guest';
  const [dismissed, setDismissed] = useState(() => new Set());

  const refresh = useCallback((signal) => {
    api('/site', { signal }).then(setSite).catch(() => {});
    api('/announcements/active', { signal }).then((r) => {
      if (!signal?.aborted) setAnnouncements({ audience, items: r.items });
    }).catch(() => {});
  }, [audience]);

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => onApiError((error) => {
    if (error.code === 'MAINTENANCE') setSite((s) => ({ ...s, maintenance: true }));
  }), []);
  useEffect(() => { document.title = site.title; }, [site.title]);

  const value = useMemo(() => ({
    site,
    announcements: announcementState?.audience === audience
      ? announcementState.items.filter((a) => !dismissed.has(a.id)) : [],
    dismiss: (id) => setDismissed((s) => new Set(s).add(id)),
    refresh,
  }), [site, announcementState, audience, dismissed, refresh]);
  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}

export const useSite = () => useContext(SiteContext);
