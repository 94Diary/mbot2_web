import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];
export const TELEMETRY_PROTOCOL = 'mbot2.telemetry.v1';
export const DEFAULT_GOOGLE_REDIRECT_URI = 'http://127.0.0.1:5173/api/v1/auth/google/callback';

function readGoogle(env) {
  const redirectUri = (env.GOOGLE_REDIRECT_URI || '').trim() || DEFAULT_GOOGLE_REDIRECT_URI;
  let url = null;
  try { url = new URL(redirectUri); } catch { /* reported below */ }
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('GOOGLE_REDIRECT_URI must be an http(s) URL.');
  }
  return {
    clientId: (env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: (env.GOOGLE_CLIENT_SECRET || '').trim(),
    redirectUri,
  };
}

export const DEFAULT_MAIL_FROM_NAME = 'mBot2 Maze Ops';

/** Gmail sender for sign-up codes. The app password is only handed to the SMTP transport. */
function readMail(env) {
  const fromName = [...String(env.MAIL_FROM_NAME || '').replace(/[\r\n]/g, '').trim()].slice(0, 100).join('');
  return {
    user: String(env.GMAIL_USER || '').trim(),
    password: String(env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, ''),
    fromName: fromName || DEFAULT_MAIL_FROM_NAME,
  };
}

export function readConfig(env) {
  const host = env.HOST || '127.0.0.1';
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('HOST must be a loopback address for this local backend.');
  }
  const origins = env.MBOT2_CORS_ORIGINS === undefined
    ? DEFAULT_ORIGINS
    : env.MBOT2_CORS_ORIGINS.split(',').map((value) => value.trim()).filter(Boolean);
  const sessionDays = Number(env.MBOT2_SESSION_DAYS || 7);
  if (!Number.isInteger(sessionDays) || sessionDays < 1 || sessionDays > 90) {
    throw new Error('MBOT2_SESSION_DAYS must be an integer from 1 to 90.');
  }
  if (env.MBOT2_COOKIE_SECURE !== undefined && !['true', 'false'].includes(env.MBOT2_COOKIE_SECURE)) {
    throw new Error('MBOT2_COOKIE_SECURE must be true or false.');
  }
  const cookieSecure = env.MBOT2_COOKIE_SECURE === 'true';
  if (env.NODE_ENV === 'production' && !cookieSecure) {
    throw new Error('Production requires HTTPS and MBOT2_COOKIE_SECURE=true.');
  }
  return {
    cookieSecure,
    host,
    port: Number(env.PORT || 8000),
    origins,
    databaseUrl: env.DATABASE_URL || null,
    dbPath: env.MBOT2_DB_PATH || join(process.cwd(), 'data', 'mbot2.db'),
    backupDir: env.MBOT2_BACKUP_DIR || join(process.cwd(), 'backups'),
    wsPath: env.MBOT2_WS_PATH || join(homedir(), 'ros2_ws'),
    sessionDays,
    google: readGoogle(env),
    mail: readMail(env),
    robotNames: (env.MBOT2_ROBOTS || 'mbot1,mbot2,mbot3,mbot4,mbot5').split(',').map((name) => name.trim()).filter(Boolean),
  };
}
