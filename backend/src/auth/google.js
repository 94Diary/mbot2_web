// Google sign-in (OAuth 2.0 code flow + PKCE, OpenID Connect). The id_token comes straight
// from Google's token endpoint over TLS, so per OIDC Core 3.1.3.7 its claims are checked
// but its signature is not. Never log codes, tokens, claims or the client secret.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { EMAIL_RE } from './users.js';

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const OAUTH_COOKIE = 'g_oauth';
export const OAUTH_COOKIE_PATH = '/api/v1/auth/google';
export const OAUTH_MAX_AGE_MS = 10 * 60 * 1000;
const TOKEN_TIMEOUT_MS = 10000;
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

const random = () => randomBytes(32).toString('base64url');

/** Same-length digests so comparing attacker-controlled text stays constant-time. */
export function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const digest = (text) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(a), digest(b));
}

export function newOAuthRequest() {
  const verifier = random();
  return {
    state: random(),
    nonce: random(),
    verifier,
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
  };
}

export function encodeOAuthCookie(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Parses the g_oauth cookie; anything unexpected is null. */
export function decodeOAuthCookie(text) {
  if (typeof text !== 'string' || !text || text.length > 2048) return null;
  try {
    const value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const strings = ['state', 'nonce', 'verifier', 'next'].every((key) => typeof value[key] === 'string' && value[key].length <= 1024);
    if (!strings || !['login', 'admin'].includes(value.entry) || !Number.isFinite(value.iat)) return null;
    return value;
  } catch {
    return null;
  }
}

export function oauthCookie(value, secure) {
  return `${OAUTH_COOKIE}=${value}; Path=${OAUTH_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${OAUTH_MAX_AGE_MS / 1000}${secure ? '; Secure' : ''}`;
}

export function clearedOAuthCookie(secure) {
  return `${OAUTH_COOKIE}=; Path=${OAUTH_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

/** Reads the payload (second part) of a JWT. Throws on anything malformed. */
export function decodeIdToken(idToken) {
  const parts = typeof idToken === 'string' ? idToken.split('.') : [];
  if (parts.length !== 3 || !parts[1]) throw new Error('Malformed id_token');
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) throw new Error('Malformed id_token');
  return claims;
}

/** 'ok', or the ?error= code for the login page. */
export function verifyGoogleClaims(claims, { clientId, nonce, now = Date.now() }) {
  if (!claims || typeof claims !== 'object') return 'GOOGLE_FAILED';
  if (!ISSUERS.includes(claims.iss)) return 'GOOGLE_FAILED';
  if (typeof claims.aud !== 'string' || !sameText(claims.aud, clientId)) return 'GOOGLE_FAILED';
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp * 1000 <= now) return 'GOOGLE_FAILED';
  if (!sameText(claims.nonce, nonce)) return 'GOOGLE_FAILED';
  if (typeof claims.sub !== 'string' || claims.sub.length < 1 || claims.sub.length > 255) return 'GOOGLE_FAILED';
  if (typeof claims.email !== 'string' || claims.email.length > 254 || !EMAIL_RE.test(claims.email.trim())) return 'GOOGLE_FAILED';
  if (claims.email_verified !== true) return 'GOOGLE_EMAIL_UNVERIFIED';
  return 'ok';
}

/** The real Google client, or null when the client id or secret is not configured. */
export function createGoogleClient({ clientId, clientSecret, redirectUri } = {}, { fetchImpl = globalThis.fetch } = {}) {
  if (!clientId || !clientSecret) return null;
  return {
    clientId,
    authorizationUrl({ state, nonce, codeChallenge }) {
      return `${GOOGLE_AUTH_URL}?${new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile',
        state, nonce, code_challenge: codeChallenge, code_challenge_method: 'S256', prompt: 'select_account',
      })}`;
    },
    async exchangeCode({ code, codeVerifier }) {
      const response = await fetchImpl(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'authorization_code', code, code_verifier: codeVerifier,
          client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri,
        }).toString(),
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      if (response.status !== 200) throw new Error(`Google token endpoint returned ${response.status}`);
      const body = await response.json();
      if (typeof body?.id_token !== 'string' || !body.id_token) throw new Error('Google token response has no id_token');
      return { id_token: body.id_token };
    },
  };
}
