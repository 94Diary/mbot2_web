// Where to send someone after signing in. Shared rules with frontend/src/lib/nextPath.js;
// both sides are tested against docs/contracts/next-path-cases.json.
const ALLOWED = /^\/(?:console|admin|account)(?:[/?#]|$)/;
const ADMIN_LOGIN = /^\/admin\/login(?:[/?#]|$)/;
const DOT_SEGMENT = /\/\.\.(?:\/|$)/;
const CONTROL_OR_SPACE = /[\u0000- \u007f]/;

export function safeNextPath(next, admin) {
  const fallback = admin ? '/admin' : '/console';
  if (typeof next !== 'string' || next.length < 1 || next.length > 512) return fallback;
  if (!ALLOWED.test(next) || ADMIN_LOGIN.test(next)) return fallback;
  if (next.includes('\\') || next.includes('//') || DOT_SEGMENT.test(next) || CONTROL_OR_SPACE.test(next)) return fallback;
  return next;
}
