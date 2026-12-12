import { createContext, useContext } from 'react';

/**
 * ค่าก่อน /site โหลดเสร็จ (docs/api.md › GET /site)
 * google_login / email_signup = false จึงไม่โชว์ปุ่ม Google และฟอร์มสมัครด้วยอีเมลจนกว่า backend ยืนยัน
 */
export const SITE_DEFAULTS = Object.freeze({
  title: 'mBot2 Maze Ops', tagline: '', registration: 'open', maintenance: false, google_login: false, email_signup: false,
});

export const SiteContext = createContext(null);

export const useSite = () => useContext(SiteContext);
