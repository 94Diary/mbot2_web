// safeNextPath: ปลายทางหลังเข้าสู่ระบบ · พฤติกรรมเดียวกับ backend/src/auth/nextPath.js
// กฎอยู่ใน docs/api.md › safeNextPath และชุดกรณีกลาง docs/contracts/next-path-cases.json

const ALLOWED = /^\/(?:console|admin|account)(?:[/?#]|$)/;
const ADMIN_LOGIN = /^\/admin\/login(?:[/?#]|$)/;
const DOT_SEGMENT = /\/\.\.(?:\/|$)/;
// eslint-disable-next-line no-control-regex -- ตั้งใจจับอักขระควบคุมตาม contract
const CONTROL_OR_SPACE = /[\u0000- \u007f]/;

export function safeNextPath(next, admin) {
  const fallback = admin ? '/admin' : '/console';
  if (typeof next !== 'string' || next.length < 1 || next.length > 512) return fallback;
  if (!ALLOWED.test(next) || ADMIN_LOGIN.test(next)) return fallback;
  if (next.includes('\\') || next.includes('//') || DOT_SEGMENT.test(next)) return fallback;
  if (CONTROL_OR_SPACE.test(next)) return fallback;
  return next;
}

/** ลิงก์ปุ่ม Google: เบราว์เซอร์เปิดเป็นลิงก์ธรรมดา ไม่ใช้ fetch */
export function googleStartHref({ next, admin }) {
  const params = new URLSearchParams({ next: safeNextPath(next, admin), entry: admin ? 'admin' : 'login' });
  return `/api/v1/auth/google/start?${params}`;
}
