# Security hardening

## Access boundaries

Public pages, published lessons and the minimal site status remain public.
Robot telemetry, map, topics, logs, mission state, simulator state/stop/start and
WebSocket snapshots require an authenticated account. Admin APIs still enforce
individual permissions on the backend. User-owned history keeps its owner/admin
checks. Registration ignores caller-supplied role/is_owner; invitations retain
the role granted by the authorized inviter.

A logged-in member can see the shared local console. This is not separate robot
ownership or multi-tenant isolation. Frontend navigation guards are supplementary.

## Login and sessions

New passwords: 12–1024 characters. Existing passwords can still log in; their
length is not retroactively changed. Password hashes use salted scrypt. Unknown
accounts still perform a password derivation and return the same credential error.
Session cookies are HttpOnly/SameSite=Lax, opaque random tokens with only their
SHA-256 hashes stored in the database. Successful login replaces the session
presented by that browser. Logout, suspension and password changes revoke sessions.
WebSockets reject guests and revoked sessions and recheck sessions every 5 seconds.
The frontend clears its live snapshot when the account/session ends.

Fixed-window limits for a single backend process:
- Login: 30 attempts per source socket IP and 10 per normalized email / 15 minutes.
- Registration: 10 attempts per source socket IP / hour.
- Password change: 10 attempts per account / 15 minutes.

Counters include successful attempts and reset when the process restarts. Keys
are hashed and bounded; a full limiter refuses new keys until capacity expires.
Forwarded IP headers are not trusted. Behind a reverse proxy all clients share
the proxy IP budget; configure verified ingress/shared limiting before public use.
Multiple backend instances require a shared limiter, not independent RAM counters.

## Browser requests and Postman

Writes with cookies must include an allowlisted Origin. Cross-site Fetch Metadata
is refused. JSON is required when a write declares a content type. Browser scripts
on other origins cannot bypass this by dropping Origin. WebSocket clients also
need an allowlisted Origin. CORS is not authentication.

For Postman: log in via POST /api/v1/auth/login with JSON, keep its cookie jar,
and send Origin: http://localhost:5173 (or another configured origin) on writes.
Unauthorized API calls return 401; insufficient privileges return 403;
throttling returns 429 with Retry-After.

## HTTPS deployment

Local HTTP: MBOT2_COOKIE_SECURE=false (default).
Public HTTPS: NODE_ENV=production and MBOT2_COOKIE_SECURE=true; terminate TLS at
a controlled reverse proxy and keep the backend bound to loopback. Production
startup refuses an insecure cookie configuration. This flag does not install TLS,
provision certificates or verify a proxy setup. API response headers prohibit
framing, content sniffing, referrer disclosure and HTML/script execution in API
responses. Configure CSP/HSTS for the frontend at the actual HTTPS web server.

Credentials stay in the ignored backend/.env, never in frontend VITE_* variables.
Unexpected API errors return generic JSON and logs record only the error code/name.
No existing account data or schema was migrated by this hardening change.

## Dependencies

ws updated to 8.23.2; compatible transitive fixes installed via npm audit fix.
node-gyp's tar is overridden to 8.1.7 because its 7.x range has no version that
clears the reported advisories. tar 8 requires Node >=22 (the app requires >=22.13).
Keep the override until upstream node-gyp supports the fixed version. Verify native
ROS installation after a clean npm ci in the deployment environment.

## Remaining before public production

Admin MFA/passkeys, verified email and a secure expiring password-reset flow are
not implemented here. Add those before exposing privileged accounts publicly.
Also configure TLS, shared rate limiting, alerting, backup access controls and a
review of database grants/RLS at deployment. Application sessions remain the
existing backend authentication system; this is not a move to Supabase Auth.
No security test suite can establish that a service cannot be hacked.
