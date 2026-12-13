import { Router } from 'express';
import { writeAudit } from '../db/audit.js';
import { getSettings } from '../db/settings.js';
import { bumpDailyVisit } from '../db/visits.js';
import { parseCookies } from '../http.js';
import {
  OAUTH_COOKIE, OAUTH_MAX_AGE_MS, clearedOAuthCookie, decodeOAuthCookie, decodeIdToken, encodeOAuthCookie,
  newOAuthRequest, oauthCookie, sameText, verifyGoogleClaims,
} from './google.js';
import { resolveGoogleAccount } from './googleAccounts.js';
import { sessionToken } from './middleware.js';
import { safeNextPath } from './nextPath.js';
import { can } from './permissions.js';
import { createSession, revokeSession, sessionCookie } from './sessions.js';
import { endGuestSession } from './trials.js';

const WINDOW_MS = 900000;
const LIMIT = 30;

/**
 * GET /auth/google/start and /auth/google/callback. Both always answer 302 (never JSON):
 * the browser arrives here by top-level navigation. `rateLimit` is the auth router's instance.
 */
export function createGoogleRouter(db, { googleClient, rateLimit, sessionDays, cookieSecure, trials }) {
  const router = Router();
  const go = (res, location) => res.status(302).location(location).end();
  const loginPath = (entry) => (entry === 'admin' ? '/admin/login' : '/login');
  const limited = (res, scope, ip) => {
    try {
      rateLimit([[scope, ip, LIMIT, WINDOW_MS]], res);
      return false;
    } catch {
      return true;
    }
  };

  router.get('/auth/google/start', (req, res) => {
    const entry = req.query.entry === 'admin' ? 'admin' : 'login';
    const fail = (code) => go(res, `${loginPath(entry)}?error=${code}`);
    if (limited(res, 'google-start-ip', req.ip)) return fail('RATE_LIMITED');
    if (!googleClient) return fail('GOOGLE_NOT_CONFIGURED');
    const { state, nonce, verifier, codeChallenge } = newOAuthRequest();
    const next = safeNextPath(req.query.next, entry === 'admin');
    res.append('Set-Cookie', oauthCookie(encodeOAuthCookie({ state, nonce, verifier, next, entry, iat: Date.now() }), cookieSecure));
    return go(res, googleClient.authorizationUrl({ state, nonce, codeChallenge }));
  });

  router.get('/auth/google/callback', async (req, res) => {
    const saved = decodeOAuthCookie(parseCookies(req.headers.cookie)[OAUTH_COOKIE]);
    const entry = saved?.entry === 'admin' ? 'admin' : 'login';
    const fail = (code) => go(res, `${loginPath(entry)}?error=${code}`);
    res.append('Set-Cookie', clearedOAuthCookie(cookieSecure));
    try {
      if (limited(res, 'google-callback-ip', req.ip)) return fail('RATE_LIMITED');
      if (!googleClient) return fail('GOOGLE_NOT_CONFIGURED');
      const { error, code, state } = req.query;
      if (error === 'access_denied') return fail('GOOGLE_CANCELLED');
      const age = saved ? Date.now() - saved.iat : NaN;
      if (error !== undefined || !saved || !(age >= 0 && age <= OAUTH_MAX_AGE_MS) ||
          typeof code !== 'string' || !code || code.length > 2048 || !sameText(state, saved.state)) {
        return fail('GOOGLE_FAILED');
      }

      let claims;
      try {
        const tokens = await googleClient.exchangeCode({ code, codeVerifier: saved.verifier });
        claims = decodeIdToken(tokens.id_token);
      } catch {
        return fail('GOOGLE_FAILED');
      }
      const verdict = verifyGoogleClaims(claims, { clientId: googleClient.clientId, nonce: saved.nonce });
      if (verdict !== 'ok') return fail(verdict);

      const { registration } = await getSettings(db);
      const result = await resolveGoogleAccount(db, claims, { registration });
      if (result.error) return fail(result.error);
      const { user } = result;
      const audit = { actorId: user.id, targetType: 'user', targetId: user.id, ip: req.ip, userAgent: req.get('user-agent') ?? null };
      if (result.created) {
        await writeAudit(db, { ...audit, action: 'user.register', summary: `สมัครสมาชิก ${user.display_name} (Google)` });
      } else if (result.linked) {
        await writeAudit(db, { ...audit, action: 'auth.google_link', summary: result.keptPassword
          ? 'ผูกบัญชี Google เข้ากับบัญชีเดิม (อีเมลยืนยันแล้ว เก็บรหัสผ่านไว้)'
          : 'ผูกบัญชี Google เข้ากับบัญชีเดิม (ลบรหัสผ่านเดิมและออกจากระบบทุกเครื่อง)' });
      }

      await revokeSession(db, sessionToken(req));
      const token = await createSession(db, user.id, { ip: req.ip, userAgent: req.get('user-agent') ?? null, days: sessionDays });
      res.append('Set-Cookie', sessionCookie(token, sessionDays, cookieSecure));
      if (req.trial) {
        if (result.created) {
          await bumpDailyVisit(db, 'trial_signups').catch((error) => console.error('Trial signup count failed:', error?.code || error?.name));
        }
        endGuestSession(req, res, trials, cookieSecure);
      }
      if (entry === 'admin') return go(res, can(user, 'admin.access') ? safeNextPath(saved.next, true) : '/admin/login');
      return go(res, safeNextPath(saved.next, false));
    } catch (error) {
      // Only the error class/code: messages may echo request data.
      console.error('Google sign-in failed:', error?.code || error?.name || 'Error');
      if (res.headersSent) return undefined;
      res.removeHeader('Set-Cookie');
      res.append('Set-Cookie', clearedOAuthCookie(cookieSecure));
      return fail('GOOGLE_FAILED');
    }
  });

  return router;
}
