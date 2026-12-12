# หน้าล็อกอิน/สมัครใหม่ + เข้าสู่ระบบด้วย Google: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** สมัครและล็อกอินได้แบบเว็บทั่วไป (รวม Google) บนหน้าใหม่ตามแบบ A2 โดยผู้ใช้เดิมยังล็อกอินด้วยรหัสผ่านได้เหมือนเดิม

**Architecture:** backend คุยกับ Google เองแบบ OAuth code flow + PKCE ผ่าน `GET /auth/google/start` และ `/auth/google/callback` แล้วออก session `sid` เดิมของแอป
การคุยกับ Google ถูกฉีดเข้า `createApp({ googleClient })` เทสจึงใช้ Google ปลอม
ฐานข้อมูลเพิ่ม `users.google_sub` และปลด NOT NULL ของ `password_hash` ทั้ง SQLite (rebuild ตาราง) และ Postgres (migration 004)
หน้าเว็บรู้ว่ามี Google จาก `GET /site` (`google_login`) และใช้ปุ่มเป็นลิงก์ธรรมดา

**Tech Stack:** Express 5, `node:crypto`, `fetch`, `node:sqlite`, `pg` · React 19, react-router 7, Vitest, Playwright · ไม่มี dependency ใหม่

**Spec:** `docs/superpowers/specs/2026-12-12-auth-google-redesign-design.md`
**Contract (source of truth):** `docs/api.md` ส่วน "บัญชีและ Google (2026-12-12)" · `docs/data-model.md` ส่วน "migration 004" · `docs/contracts/next-path-cases.json`

## Global Constraints

- ห้ามเพิ่ม dependency ใช้ `fetch` และ `node:crypto` ของ Node เท่านั้น
- ห้ามโหลดสคริปต์หรือฟอนต์ของ Google บนหน้าเว็บ โลโก้ G เป็น SVG ในโค้ด
- `GOOGLE_CLIENT_SECRET`, token, `code`, `id_token` และ `sub` ห้ามโผล่ในเบราว์เซอร์, URL, log หรือ audit
- ห้ามผูก Google เข้าบัญชีเดิมถ้า `email_verified !== true` · ห้ามเขียนทับ `google_sub` ที่มีอยู่แล้ว
- `next` ผ่าน `safeNextPath` เสมอ ทั้งสองฝั่ง และใช้ชุดกรณี `docs/contracts/next-path-cases.json` ชุดเดียว
- รหัสผ่าน 8–1024 ตัว (`MIN_PASSWORD_LENGTH = 8`)
- ห้ามแก้ migration 001–003 · migration ใหม่คือ `backend/migrations/postgres/004_google_login.sql`
- ห้ามลบโค้ดรหัสเชิญ, ตาราง `invites` และ `/admin/invites`
- ไม่ตั้ง `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` → เว็บใช้งานได้ปกติ แต่ไม่มีปุ่ม Google
- frontend: ใช้ token ใน `styles/tokens.css` ทั้งหมด ทำทั้งธีมมืดและสว่าง ใช้ได้ที่ 360px, 768px, desktop และหยุดอนิเมชันเมื่อ `prefers-reduced-motion`
- frontend lint: 0 error และ warning ไม่เกิน 39 (แก้ไฟล์ไหน แก้ warning ในไฟล์นั้นด้วย)
- ข้อความ UI และเอกสารเป็นภาษาไทย · ชื่อไฟล์/ตัวแปรเป็นภาษาอังกฤษ
- ห้าม commit (ผู้ใช้สั่งเอง) · ห้ามอ่าน `backend/.env` ยกเว้นขั้น [lead] ที่ใช้ `node --env-file` โดยไม่พิมพ์ค่า

## Review Focus

1. **บัญชี Google ที่ไม่มีรหัสผ่าน + รหัส dummy:** โค้ดเดิมใช้ `user?.password_hash ?? dummyHash` เมื่อ hash เป็น null จะเทียบกับ dummy hash
   ถ้ามีคนส่งรหัส `unknown-account-dummy-password` มาจะล็อกอินบัญชีนั้นได้ ต้องได้ 401 → เทสใน Task 2
2. **origin policy บล็อก callback:** การ redirect กลับจาก Google มี `Sec-Fetch-Site: cross-site` ซึ่ง `middleware/origin.js` ตอบ 403
   flow จะพังกับ Google จริงทั้งที่เทสผ่าน ถ้าเทสไม่ส่ง header นี้ → เทสใน Task 3 ต้องส่ง header นี้ทุก callback และเทสว่า path อื่นยังถูกบล็อก
3. **ฐาน SQLite เก่าที่มีข้อมูลอ้างถึง users:** rebuild ตารางแล้ว session/ภารกิจต้องไม่หายและ FK ต้องผ่าน → เทสใน Task 1
4. **ไฟล์สำรองก่อน 004:** กู้คืนแล้วต้องไม่ได้ `INVALID_BACKUP` เพราะขาดคอลัมน์ `google_sub` → เทสใน Task 1
5. **`?error=` ที่ผู้ใช้แต่งเอง** เช่น `__proto__`, `toString` หรือ `<script>`: ต้องแสดงข้อความ `GOOGLE_FAILED` ไม่แสดงค่าดิบและไม่พัง → เทสใน Task 5

---

## โครงไฟล์

**backend** (route → service → repo)

| ไฟล์ | ชั้น | หน้าที่ |
|---|---|---|
| `src/db/schema.sql` | repo | นิยาม `users` ใหม่สำหรับฐานใหม่ |
| `src/db/index.js` | repo | rebuild `users` ของฐาน SQLite เก่า ครั้งเดียว |
| `migrations/postgres/004_google_login.sql` | migration | ตาม data-model.md |
| `src/db/postgres.js` | repo | `assertSchemaCurrent(db)` |
| `src/system/backups.js` | service | `LEGACY_COLUMN_DEFAULTS.users` |
| `src/auth/passwords.js` | service | `MIN_PASSWORD_LENGTH = 8` |
| `src/auth/users.js` | repo | `publicUser.has_password`, ค้นหาโดย sub/อีเมลรวม deleted, ผูก sub, สร้างบัญชีไม่มีรหัสผ่าน |
| `src/auth/routes.js` | route | แก้ login/register/me-password และ mount Google routes |
| `src/auth/nextPath.js` | service | `safeNextPath` |
| `src/auth/google.js` | service | client จริงของ Google, PKCE, cookie `g_oauth`, ตรวจ claim |
| `src/auth/googleAccounts.js` | service | กฎของบัญชี (หา/ผูก/สร้าง) |
| `src/auth/googleRoutes.js` | route | `/auth/google/start`, `/auth/google/callback` |
| `src/middleware/origin.js` | middleware | ยกเว้น cross-site เฉพาะ callback |
| `src/db/settings.js` | repo | ค่าเริ่มต้น `open`, validator `open`/`closed` |
| `src/config/security.js` | config | `google: { clientId, clientSecret, redirectUri }` |
| `src/app.js`, `src/index.js`, `scripts/create-owner.js`, `.env.example` | composition | ฉีด `googleClient`, `/site.google_login`, เรียก `assertSchemaCurrent` |

**frontend** (ui → features → pages → layouts, lib ใช้ได้ทุกชั้น)

| ไฟล์ | ชั้น | หน้าที่ |
|---|---|---|
| `src/lib/nextPath.js` | lib | `safeNextPath`, `googleStartHref` |
| `src/lib/authErrors.js` | lib | ข้อความของ `?error=` |
| `src/lib/site.jsx` | lib | ค่าเริ่มต้น `registration: 'open'`, `google_login: false` |
| `src/features/auth/AuthShell.jsx` | features | โครงสองฝั่งแบบ A2 + ลายเขาวงกต |
| `src/features/auth/GoogleButton.jsx` | features | ปุ่ม Google (ลิงก์) |
| `src/features/auth/PasswordStrength.jsx`, `passwordScore.js` | features | แถบความแข็งแรง 4 ขั้น |
| `src/pages/Auth.jsx` | pages | Login, Register, Account ใหม่ |
| `src/pages/admin/Settings.jsx`, `src/pages/admin/Audit.jsx` | pages | โหมดสมัคร เปิด/ปิด, ป้ายกลุ่ม `auth.` |
| `src/main.jsx` | root | ย้าย `/register` ออกจาก `PublicLayout` ไปอยู่ข้าง `/login` |
| `src/styles/tokens.css` (+ `design.css` หรือ `layouts.css`) | styles | `--google-bg`, `--google-line`, `--google-ink` ทั้งสองธีม |

> ชั้นของ `AuthShell`: spec ให้เลือกระหว่าง `layouts/` กับ `features/auth/` · plan เลือก `features/auth/` เพราะ `pages/Auth.jsx` เป็นคนเรียก และ pages import layouts ไม่ได้

---

## กลุ่มงานขนาน

```
กลุ่ม A (ขนานกัน)
  backend-builder:  Task 1 → Task 2 → Task 3      (เรียงกัน เพราะใช้คอลัมน์/ฟังก์ชันจาก task ก่อนหน้า)
                                    └─ Task 4 (เอกสาร GOOGLE_SETUP.md ทำขนานกับ Task 3 ได้)
  ui-builder:       Task 5 → Task 6 → Task 7 → Task 8
กลุ่ม B   qa-reviewer: Task 9 (หลังกลุ่ม A เสร็จทั้งหมด)
กลุ่ม C   lead:        Task 10 (หลัง Task 9 PASS เท่านั้น)
กลุ่ม D   ผู้ใช้ + lead: Task 11 (หลังผู้ใช้สร้าง OAuth Client ตาม docs/GOOGLE_SETUP.md)
```

backend กับ ui ไม่ต้องคุยกัน ทั้งคู่ยึด `docs/api.md` และ `docs/contracts/next-path-cases.json`
ถ้าคนไหนต้องเปลี่ยน contract ให้หยุดแล้วรายงานกลับ architect

คำสั่งพื้นฐาน (ต้อง source nvm ก่อนทุกครั้ง):
```bash
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
cd /home/serford/mbot2_web/backend && npm test        # ก่อนเริ่ม: 121 tests, pass 120, skipped 1
cd /home/serford/mbot2_web/frontend && npm run check
```

---

### Task 1 [backend-builder]: schema, migration 004, ตรวจ schema ตอนเปิด, ไฟล์สำรองเก่า

**Files:**
- Modify: `backend/src/db/schema.sql`, `backend/src/db/index.js`, `backend/src/db/postgres.js`, `backend/src/system/backups.js`, `backend/src/index.js`, `backend/scripts/create-owner.js`
- Create: `backend/migrations/postgres/004_google_login.sql`
- Test: `backend/test/db.test.js`, `backend/test/backup-migrations.test.js`, `backend/test/postgres.test.js`

**Interfaces:**
- Produces: คอลัมน์ `users.google_sub` (unique, null ได้) และ `users.password_hash` (null ได้) ในทั้งสองฐาน
- Produces: `export async function assertSchemaCurrent(db): Promise<void>` ใน `src/db/postgres.js` · SQLite = ไม่ทำอะไร · Postgres ที่ไม่มี `google_sub` = throw ข้อความตาม data-model.md

- [ ] **Step 1: เขียนเทสที่ต้องล้มก่อน** ใน `test/db.test.js`
  - `legacy SQLite users table is rebuilt without losing rows`
    - สร้างไฟล์ฐานใน temp dir ด้วย `DatabaseSync` โดยใช้ข้อความ `schema.sql` ที่แทนนิยาม users ใหม่กลับเป็นแบบเก่า (`password_hash TEXT NOT NULL,` และไม่มี `google_sub`)
    - ใส่ user 1 คน (hash จาก `hashPassword(PASSWORD)`), session 1 แถว, mission 1 แถว และ `site_settings('registration', '"invite"')` แล้วปิด
    - `openDb(path)` แล้ว assert:
      - `PRAGMA table_info(users)` ได้ `password_hash.notnull === 0` และมี `google_sub`
      - user, session, mission ยังอยู่ครบ
      - `PRAGMA foreign_key_check` ว่าง
      - `registration` ใน `site_settings` เป็น `'"open"'`
      - `startTestApp({ db })` แล้วล็อกอินด้วย `PASSWORD` ได้ 200
  - `opening a current database twice does not rebuild users` → เปิดซ้ำได้ ข้อมูลเท่าเดิม
  - `google_sub is unique but allows many nulls` → insert สอง user ที่ sub เป็น null ได้ · sub ซ้ำ → throw
  - `assertSchemaCurrent checks only Postgres`
    - `{ kind: 'sqlite' }` → resolve
    - `{ kind: 'postgres', query: async () => ({ rows: [] }) }` → reject ด้วย `/migration 004/`
    - `{ kind: 'postgres', query: async () => ({ rows: [{ column_name: 'google_sub' }] }) }` → resolve
- [ ] **Step 2: เขียนเทสใน `test/backup-migrations.test.js`**
  - `backups made before migration 004 restore with google_sub null`
  - ใช้ snapshot ที่ตาราง `users` ไม่มีคอลัมน์ `google_sub` (สร้างแบบเดียวกับเทส legacy เดิมของไฟล์นี้)
  - กู้คืนต้องสำเร็จ และทุกแถวได้ `google_sub === null`
- [ ] **Step 3: เพิ่มใน `test/postgres.test.js`** (ข้ามเมื่อไม่มี env · ส่วนที่รันจริงอยู่ใน Task 10)
  - หลังรัน migration ทุกไฟล์
    - `createUser` แบบไม่มีรหัสผ่านได้ (ใช้ interface จาก Task 2: ใส่ step นี้ตอนทำ Task 2 ก็ได้)
    - sub ซ้ำ → reject
  - insert `site_settings('registration','"invite"')` แล้วรัน 004 ซ้ำ → ได้ `'"open"'` (พิสูจน์ว่ารันซ้ำได้)
  - `assertSchemaCurrent(db)` resolve
- [ ] **Step 4: รันแล้วต้องล้ม** `node --test test/db.test.js test/backup-migrations.test.js`
- [ ] **Step 5: ลงมือ** ตาม data-model.md ส่วน "migration 004"
  - `schema.sql` ใส่ `google_sub TEXT UNIQUE` ใน `CREATE TABLE` (ห้ามมี `CREATE INDEX` แยก)
  - `index.js` rebuild ตามขั้น 1–5 ใน data-model.md
  - `004_google_login.sql` ตามข้อความใน data-model.md
  - `LEGACY_COLUMN_DEFAULTS.users = { google_sub: null }`
  - `assertSchemaCurrent` query: `SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'google_sub'`
  - เรียก `await assertSchemaCurrent(db)` ใน `src/index.js` และ `scripts/create-owner.js` ทันทีหลัง `openConfiguredDb`
  - **ห้าม** เรียกใน `openPostgres`
- [ ] **Step 6: รันแล้วต้องผ่าน** `npm test` → fail 0

### Task 2 [backend-builder]: กติการหัสผ่าน, has_password, โหมดสมัคร

**Files:**
- Modify: `backend/src/auth/passwords.js`, `backend/src/auth/users.js`, `backend/src/auth/routes.js`, `backend/src/db/settings.js`, `backend/src/app.js` (เฉพาะ `/site` normalize registration)
- Test: `backend/test/auth.test.js`, `backend/test/security.test.js`, `backend/test/db.test.js`, `backend/test/admin.test.js`

**Interfaces:**
- Consumes: คอลัมน์จาก Task 1
- Produces (ใน `src/auth/users.js`)
  - `publicUser(user)` เพิ่ม `has_password: user.password_hash != null` และห้ามมี `google_sub`
  - `findUserByGoogleSub(db, sub: string): Promise<row|null>` รวมแถว deleted
  - `findUserByEmailAnyStatus(db, email: string): Promise<row|null>` ไม่สนตัวพิมพ์ รวมแถว deleted
  - `createUser(db, { email, displayName, password = null, googleSub = null, role = 'member', isOwner = false })` → `password` เป็น null = `password_hash` NULL
  - `linkGoogleSub(db, userId: string, sub: string): Promise<boolean>` → `UPDATE … WHERE id = ? AND google_sub IS NULL` แล้วคืน `changes === 1`

- [ ] **Step 1: แก้และเขียนเทสที่ต้องล้มก่อน**
  - `security.test.js`: เปลี่ยนชื่อเทส `new accounts require 12 characters…` เป็น `new accounts require 8 characters…`
    - รหัส 7 ตัว (`'sevench'`) → 400 และ `fields.password === 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว'`
    - รหัส 8 ตัว (`'eightchr'`) → 201
    - รหัส 1025 ตัว → 400
  - `security.test.js` เทสใหม่ `account without a password cannot log in even with the dummy password`
    - `createUser(db, { email: 'g@test.local', displayName: 'G', password: null })`
    - login ด้วย `'unknown-account-dummy-password'` → 401 `BAD_CREDENTIALS`
    - login ด้วย `''` → 400 หรือ 401 (ห้าม 200)
  - `auth.test.js`
    - `me reports has_password`: ผู้ใช้ปกติได้ `user.has_password === true` ใน `/me`, `/auth/login`, `/auth/register` และไม่มี key `google_sub`
    - `password change on an account without a password returns NO_PASSWORD`
      - สร้าง user `password: null` แล้วสร้าง session ด้วย `createSession` และส่ง cookie `sid`
      - POST `/me/password` → 409 `NO_PASSWORD`
    - แก้ `register follows the registration mode`: โหมด `invite` → 403 `REGISTRATION_CLOSED` (เดิม 400)
    - แก้ `invite code registers with the invite role once`: ตั้งโหมด `open` แทน `invite` (ผลอื่นเหมือนเดิม)
  - `db.test.js`: ค่าเริ่มต้น `registration === 'open'` · `validateSettings({ registration: 'invite' })` → `{ registration: 'ค่าไม่ถูกต้อง' }`
  - `admin.test.js` บรรทัด PATCH `registration: 'invite'`
    - เปลี่ยนเป็น `'closed'` แล้ว assert 200
    - เพิ่ม assert ว่า `'invite'` → 400
  - เทสใหม่ `site maps a stored invite mode to closed`: `setSettings(db, { registration: 'invite' })` → `GET /site` ได้ `registration === 'closed'`
- [ ] **Step 2: รันแล้วต้องล้ม** `npm test`
- [ ] **Step 3: ลงมือ**
  - login: ถ้าไม่มี user หรือ `password_hash` เป็น null ให้ `await verifyPassword(password, await dummyHash)` แล้วถือว่า **ไม่ผ่านเสมอ**
    - ทางที่แนะนำ: สร้าง dummy hash จากรหัสสุ่ม `randomBytes(32)` แทนข้อความคงที่
  - `/me/password`: ถ้า `req.user.password_hash == null` → 409 `NO_PASSWORD` ตาม api.md ก่อนตรวจ `current`
  - register: `registration !== 'open'` → 403 `REGISTRATION_CLOSED` (ทางรหัสเชิญเดิมคงไว้)
  - `/site`: ถ้าค่าที่เก็บไม่ใช่ `open` ให้ตอบ `closed`
- [ ] **Step 4: รันแล้วต้องผ่าน** `npm test` → fail 0

### Task 3 [backend-builder]: Google flow

**Files:**
- Create: `backend/src/auth/nextPath.js`, `backend/src/auth/google.js`, `backend/src/auth/googleAccounts.js`, `backend/src/auth/googleRoutes.js`
- Modify: `backend/src/auth/routes.js` (mount), `backend/src/middleware/origin.js`, `backend/src/config/security.js`, `backend/src/app.js`, `backend/src/index.js`, `backend/.env.example`
- Test: `backend/test/next-path.test.js`, `backend/test/google.test.js`, `backend/test/helpers.js` (เพิ่ม `fakeGoogle`, `fakeIdToken`)

**Interfaces:**
- Consumes: Task 2 (`findUserByGoogleSub`, `findUserByEmailAnyStatus`, `createUser`, `linkGoogleSub`, `refreshStatus`, `publicUser`)
- Produces
  - `safeNextPath(next: unknown, admin: boolean): string` (`src/auth/nextPath.js`) ตามกฎใน api.md
  - `createGoogleClient({ clientId, clientSecret, redirectUri }, { fetchImpl = globalThis.fetch } = {}): GoogleClient | null` (`src/auth/google.js`)
    - คืน `null` เมื่อไม่มี id หรือ secret
    - ค่าคงที่: `GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'`, `GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'`
    - `newOAuthRequest(): { state, nonce, verifier, codeChallenge }` และ `encodeOAuthCookie(obj): string` / `decodeOAuthCookie(text): object | null` (รูปแบบตาม api.md)
  - `GoogleClient`
    - `clientId: string`
    - `authorizationUrl({ state, nonce, codeChallenge }): string`
    - `exchangeCode({ code, codeVerifier }): Promise<{ id_token: string }>` → throw เมื่อ HTTP ≠ 200, เกิน 10 วินาที (`AbortSignal.timeout(10000)`) หรือไม่มี `id_token`
  - `verifyGoogleClaims(claims, { clientId, nonce, now = Date.now() }): 'ok' | 'GOOGLE_FAILED' | 'GOOGLE_EMAIL_UNVERIFIED'` ตามข้อ 6–7 ใน api.md
  - `decodeIdToken(idToken: string): object` อ่าน payload (ส่วนที่ 2) แบบ base64url JSON · ผิดรูป → throw
  - `resolveGoogleAccount(db, claims, { registration }): Promise<{ user, created: boolean, linked: boolean } | { error: string }>` (`src/auth/googleAccounts.js`) ตามตารางกฎใน api.md
  - `createApp({ …, googleClient = null })` · `createAuthRouter(db, { sessionDays, cookieSecure, googleClient })`
  - `readConfig(env).google = { clientId, clientSecret, redirectUri }`
    - ค่าว่างเป็น `''`
    - `redirectUri` ค่าเริ่มต้น `http://127.0.0.1:5173/api/v1/auth/google/callback`
    - ถ้า parse เป็น URL http(s) ไม่ได้ → throw
  - test helpers ใน `test/helpers.js`
    - `fakeIdToken(claims): string` ได้ `header.payload.sig` แบบ base64url
    - `fakeGoogle({ clientId = 'test-client.apps.googleusercontent.com', claims = {}, fail = false })` คืน `GoogleClient` ที่
      - `authorizationUrl` คืน `https://accounts.google.test/auth?<query ครบตาม api.md>`
      - `exchangeCode` คืน `{ id_token: fakeIdToken({ iss: 'https://accounts.google.com', aud: clientId, exp: now + 3600, sub: 'g-sub-1', email: 'new@example.com', email_verified: true, name: 'New Person', nonce: <nonce ล่าสุดจาก authorizationUrl>, ...claims }) }`
      - `fail = true` → throw
      - บันทึก `calls` ไว้ให้เทสตรวจ (ห้ามมีเน็ตจริง)

- [ ] **Step 1: `test/next-path.test.js`**
  - อ่าน `../../docs/contracts/next-path-cases.json` ด้วย `readFileSync(new URL(…, import.meta.url))`
  - ทุกกรณีต้อง `assert.equal(safeNextPath(c.next, c.admin), c.expected)`
- [ ] **Step 2: `test/google.test.js`** ใช้ `fetch(…, { redirect: 'manual' })`
  - callback ทุกครั้งส่ง `Sec-Fetch-Site: cross-site` และ cookie `g_oauth` ที่ได้จาก start
  - helper ในไฟล์: `startFlow(base, query) → { location, cookie, state }` และ `callback(base, { cookie, state, code = 'fake-code', error }) → { status, location, setCookies }`

  | เทส | assert |
  |---|---|
  | `start redirects to Google with PKCE and a g_oauth cookie` | 302 · Location มี `code_challenge_method=S256`, `scope=openid+email+profile` (หรือ `%20`), `prompt=select_account`, `state`, `nonce`, `code_challenge` · Set-Cookie มี `g_oauth=`, `Path=/api/v1/auth/google`, `HttpOnly`, `SameSite=Lax`, `Max-Age=600` |
  | `start without Google config redirects with GOOGLE_NOT_CONFIGURED` | `googleClient: null` → `/login?error=GOOGLE_NOT_CONFIGURED` · `entry=admin` → `/admin/login?error=GOOGLE_NOT_CONFIGURED` · ไม่มี `g_oauth` |
  | `site reports google_login` | มี fake → `google_login === true` · null → `false` |
  | `new Google user is created when registration is open` | Location `/console` · ได้ `sid` · `/me` ได้ `has_password === false`, role `member` · audit มี `user.register` |
  | `display name falls back to the email local part` | `name: '   '`, email `'abc@example.com'` → `display_name === 'abc'` · name 60 ตัว → ยาว 40 |
  | `registration closed or stale invite blocks new Google users` | `closed` และ `invite` → `REGISTRATION_CLOSED` · ไม่มีแถวใหม่ |
  | `linked Google account signs in` | มี `google_sub = 'g-sub-1'` อยู่แล้ว → สำเร็จ ไม่มีแถวใหม่ |
  | `verified email links to an existing password account` | user `Nok@Example.com` มีรหัสผ่าน · claim email `nok@example.com` → สำเร็จ · `google_sub` ถูกตั้ง · audit `auth.google_link` · ล็อกอินด้วยรหัสผ่านเดิมยังได้ 200 |
  | `unverified email is rejected` | `email_verified: false` และ `'true'` (string) → `GOOGLE_EMAIL_UNVERIFIED` · ไม่สร้าง ไม่ผูก |
  | `email bound to another Google account is rejected` | user มี `google_sub = 'other'` · claim email ตรง sub `'g-sub-1'` → `GOOGLE_ACCOUNT_MISMATCH` · `google_sub` ยังเป็น `'other'` |
  | `deleted accounts are not revived` | ทั้งกรณีเจอด้วย sub และด้วยอีเมล (status deleted) → `ACCOUNT_DELETED` · จำนวน users เท่าเดิม · ไม่มี 500 |
  | `suspended accounts cannot use Google` | สถานะ suspended → `SUSPENDED` · ไม่ผูก sub |
  | `bad id_token claims are rejected` | nonce ผิด, aud ผิด, iss `https://evil.example`, exp ที่ผ่านไปแล้ว, ไม่มี sub → `GOOGLE_FAILED` ทุกกรณี |
  | `state mismatch, missing cookie, Google error and exchange failure fail safely` | state ไม่ตรง → `GOOGLE_FAILED` · ไม่มี cookie → `/login?error=GOOGLE_FAILED` · `error=access_denied` → `GOOGLE_CANCELLED` · `error=server_error` → `GOOGLE_FAILED` · `fail: true` → `GOOGLE_FAILED` · ไม่มีกรณีไหนได้ `sid` |
  | `g_oauth older than 10 minutes is rejected` | แก้ `iat` ใน cookie ให้เก่า 11 นาที → `GOOGLE_FAILED` |
  | `admin entry sends non-admins back to the admin login` | `entry=admin` · member → `/admin/login` · admin → `/admin` |
  | `external next falls back to the default` | start `next=https://evil.example` → callback Location `/console` · แก้ `next` ใน cookie เป็น `//evil.example` → `/console` |
  | `callback clears g_oauth` | Set-Cookie มี `g_oauth=;` และ `Max-Age=0` ทั้งตอนสำเร็จและล้มเหลว |
  | `cross-site requests are still rejected outside the callback` | `GET /api/v1/me` + `Sec-Fetch-Site: cross-site` → 403 `ORIGIN_DENIED` · `GET /api/v1/auth/google/start` + cross-site → 403 |
  | `Google flow is rate limited per IP` | start 31 ครั้ง → ครั้งที่ 31 ได้ `/login?error=RATE_LIMITED` |
  | `real client sends the secret only in the token request body` | `createGoogleClient({ clientId: 'cid', clientSecret: 'test-secret-xyz', redirectUri }, { fetchImpl: stub })` · `authorizationUrl` ไม่มี `test-secret-xyz` · stub ได้ POST ไป `https://oauth2.googleapis.com/token` แบบ `application/x-www-form-urlencoded` ที่มี `grant_type=authorization_code`, `code`, `code_verifier`, `client_id`, `client_secret`, `redirect_uri` · stub ตอบ 400 → throw · `createGoogleClient({ clientId: '', clientSecret: 'x' })` → `null` |
  | `secrets never leak` | ใช้ client จริงจากแถวบน (stub ตอบ `{ id_token: fakeIdToken(...) }`) ทำ flow สำเร็จ + ล้มเหลว · ทุก Location, body และทุกแถวของ `audit_log` (ทุกคอลัมน์ต่อกันเป็นข้อความ) ไม่มี `'fake-code'`, `'g-sub-1'`, `'test-secret-xyz'` หรือข้อความ id_token |

- [ ] **Step 3: รันแล้วต้องล้ม** `node --test test/next-path.test.js test/google.test.js`
- [ ] **Step 4: ลงมือ**
  - `origin.js`: ยกเว้นเงื่อนไข `sec-fetch-site === 'cross-site'` เฉพาะ `request.method === 'GET' && request.path === '/auth/google/callback'` (middleware อยู่ใต้ `/api/v1` จึงเห็น path แบบตัด prefix แล้ว)
  - `googleRoutes.js`: callback ห่อทั้งหมดด้วย try/catch แล้ว redirect เสมอ ห้ามโยนไปที่ `errorHandler` (ซึ่งตอบ JSON)
  - rate limit ใช้ instance เดียวกับ auth router
  - `.env.example`: เพิ่ม `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_SECRET=`, `# GOOGLE_REDIRECT_URI=http://127.0.0.1:5173/api/v1/auth/google/callback` พร้อมคอมเมนต์ให้ดู `docs/GOOGLE_SETUP.md`
  - `index.js`: `googleClient: createGoogleClient(config.google)` · log บรรทัดเดียว `Google sign-in: เปิด` หรือ `ปิด` ห้าม log ค่า id/secret
- [ ] **Step 5: รันแล้วต้องผ่าน** `npm test` → fail 0 · `grep -rn "console\.\(log\|error\|warn\)" src/auth` ต้องไม่มีบรรทัดที่พิมพ์ token, code, claims หรือ config

### Task 4 [backend-builder]: `docs/GOOGLE_SETUP.md` (ขนานกับ Task 3 ได้)

**Files:**
- Create: `docs/GOOGLE_SETUP.md`
- Modify: `docs/README.md` (เพิ่มลิงก์)

- [ ] **Step 1: เขียนเอกสารภาษาไทยให้ครอบคลุมเรื่องต่อไปนี้**
  1. สร้างโปรเจกต์ใน Google Cloud Console → OAuth consent screen
     - External, scope `openid`, `email`, `profile`
     - กด **Publish app** (scope ชุดนี้ไม่ต้องรอ Google ตรวจ) ไม่อย่างนั้นเข้าได้เฉพาะบัญชีทดสอบ
  2. Credentials → Create OAuth client ID → ประเภท **Web application**
     - Authorized redirect URI: `http://127.0.0.1:5173/api/v1/auth/google/callback` ตรงตัวอักษร
     - Google อนุญาต http เฉพาะ localhost/loopback IP
     - ต้องเปิดเว็บที่ `http://127.0.0.1:5173` ไม่ใช่ `localhost:5173` เพราะ cookie แยกตาม host
     - ไม่ต้องใส่ Authorized JavaScript origins
  3. ใส่ `GOOGLE_CLIENT_ID` และ `GOOGLE_CLIENT_SECRET` ใน `backend/.env` ของแต่ละเครื่อง แล้วรีสตาร์ต backend · ดูบรรทัด log `Google sign-in: เปิด`
  4. ไม่ใส่ค่า → เว็บใช้ได้ แต่ไม่มีปุ่ม Google
  5. **ห้ามส่ง client secret ทางแชทสาธารณะหรือ commit** ถ้าหลุดให้กด Reset secret ใน Console
  6. ตารางแก้ปัญหา: `redirect_uri_mismatch`, `access_blocked` (ยังไม่ Publish), `?error=GOOGLE_NOT_CONFIGURED`, `?error=GOOGLE_FAILED` หลังเปลี่ยนเครื่อง (cookie หมดอายุหรือเปิดผ่าน localhost)
- [ ] **Step 2: ตรวจ** `grep -n "GOOGLE_CLIENT_SECRET=" docs/GOOGLE_SETUP.md` ต้องไม่มีค่าจริงตามหลัง `=`

### Task 5 [ui-builder]: nextPath, ข้อความ error, ค่าเริ่มต้นของ site

**Files:**
- Create: `frontend/src/lib/nextPath.js`, `frontend/src/lib/nextPath.test.js`, `frontend/src/lib/authErrors.js`, `frontend/src/lib/authErrors.test.js`
- Modify: `frontend/src/lib/site.jsx`

**Interfaces:**
- Produces
  - `safeNextPath(next: unknown, admin: boolean): string` ตามกฎใน api.md
  - `googleStartHref({ next: string, admin: boolean }): string` → `/api/v1/auth/google/start?` + `URLSearchParams({ next: safeNextPath(next, admin), entry: admin ? 'admin' : 'login' })`
  - `AUTH_ERROR_MESSAGES` (object ที่ `Object.freeze` แล้ว) ตามตารางใน api.md
  - `authErrorMessage(code: unknown): string` → ใช้ `Object.hasOwn` · ไม่รู้จัก = ข้อความ `GOOGLE_FAILED`
  - `site` ค่าเริ่มต้น `{ title: 'mBot2 Maze Ops', tagline: '', registration: 'open', maintenance: false, google_login: false }`

- [ ] **Step 1: เขียนเทสที่ต้องล้มก่อน**
  - `nextPath.test.js`
    - อ่าน `docs/contracts/next-path-cases.json` ด้วย `readFileSync(new URL('../../../docs/contracts/next-path-cases.json', import.meta.url))`
    - ทุกกรณี `expect(safeNextPath(c.next, c.admin)).toBe(c.expected)`
    - `googleStartHref({ next: '/console/history', admin: false })` → `'/api/v1/auth/google/start?next=%2Fconsole%2Fhistory&entry=login'`
    - `googleStartHref({ next: 'https://evil.example', admin: true })` → `'/api/v1/auth/google/start?next=%2Fadmin&entry=admin'`
  - `authErrors.test.js`
    - `authErrorMessage('SUSPENDED')` → `'บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล'`
    - `'GOOGLE_CANCELLED'` → `'ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว'`
    - ทั้ง 9 รหัสใน api.md มีข้อความ
    - `'__proto__'`, `'toString'`, `'<script>'`, `null` → `'เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง'`
- [ ] **Step 2: รันแล้วต้องล้ม** `npx vitest run src/lib`
- [ ] **Step 3: ลงมือ** และเปลี่ยน `loginDestination` เดิมใน `pages/Auth.jsx` ให้เรียก `safeNextPath` (ลบฟังก์ชันเดิม)
- [ ] **Step 4: รันแล้วต้องผ่าน** `npx vitest run src/lib`

### Task 6 [ui-builder]: หน้าล็อกอินและสมัครแบบ A2

**Files:**
- Create: `frontend/src/features/auth/AuthShell.jsx`, `GoogleButton.jsx`, `PasswordStrength.jsx`, `passwordScore.js`
- Modify: `frontend/src/pages/Auth.jsx` (Login, Register), `frontend/src/main.jsx`, `frontend/src/styles/tokens.css` และไฟล์ CSS ที่เกี่ยวข้อง
- Test: `frontend/src/pages/Auth.test.jsx`

**Interfaces:**
- Consumes: `safeNextPath`, `googleStartHref`, `authErrorMessage` (Task 5) · `site.google_login`, `site.registration` (contract)
- Produces
  - `AuthShell({ variant: 'login' | 'register', children })`
  - `GoogleButton({ href: string, label: string })` → `<a>` ที่กดแล้วขึ้นสถานะกำลังโหลด (`aria-busy="true"`)
  - `PasswordStrength({ value: string })`
  - `passwordScore(value: string): 0 | 1 | 2 | 3 | 4` (สูตรให้ builder เลือก)

- [ ] **Step 1: เขียนเทสที่ต้องล้มก่อน** ใน `Auth.test.jsx` (mock `lib/auth.jsx`, `lib/site.jsx` ด้วย `vi.mock` และ render ใน `MemoryRouter`)
  - `register blocks mismatched passwords`
    - กรอก `abcdefgh` / `abcdefgx` แล้วกดสร้างบัญชี → เห็น `รหัสผ่านทั้งสองช่องไม่ตรงกัน` และ `register` ไม่ถูกเรียก
    - กรอกตรงกัน → `register` ถูกเรียกด้วย `{ display_name, email, password }` เท่านั้น (ไม่มี confirm และ invite)
  - `Google button follows site.google_login`
    - `google_login: true` ที่ `/login` → ลิงก์ชื่อ `เข้าสู่ระบบด้วย Google` มี href `'/api/v1/auth/google/start?next=%2Fconsole&entry=login'`
    - `<Login admin />` → href `'/api/v1/auth/google/start?next=%2Fadmin&entry=admin'`
    - `google_login: false` → ไม่มีลิงก์นี้ · หน้าสมัครใช้ชื่อ `สมัครด้วย Google`
  - `login shows the message for ?error= and never the raw value`
    - `/login?error=SUSPENDED` → เห็น `บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล`
    - `/login?error=%3Cb%3Ex` → เห็นข้อความ GOOGLE_FAILED และไม่เห็น `<b>x`
  - `register link and page follow registration mode`: `registration: 'closed'` → หน้าสมัครแสดง "ปิดรับสมัครชั่วคราว" (ข้อความต้องไม่พูดถึงรหัสเชิญ) และหน้าล็อกอินไม่มีลิงก์สมัคร
- [ ] **Step 2: รันแล้วต้องล้ม** `npx vitest run src/pages/Auth.test.jsx`
- [ ] **Step 3: ลงมือ** ตาม spec ส่วน "หน้าเว็บ" และ `docs/mockup/auth-a2.html`
  - ลำดับช่องและข้อความตาม spec
  - ลบ `LoginStatus` และแถบสถานะระบบออก
  - ลิงก์ "← กลับหน้าแรก" มุมขวาบน
  - มือถือ: ฝั่งซ้ายเหลือแถบสูงประมาณ 100px
  - token ใหม่ใน `tokens.css`: `--google-bg`, `--google-line`, `--google-ink`
    - มืด: `#131314` / `#8E918F` / `#E3E3E3`
    - สว่าง: `#FFFFFF` / `#747775` / `#1F1F1F`
    - ถ้าต้องมีเงาเรืองของปุ่มให้เพิ่มเป็น token
  - ห้ามใส่สี hex ใน JSX
  - อนิเมชันเส้นทางเขาวงกตหยุดใน `@media (prefers-reduced-motion: reduce)`
  - อ่าน `?error=` ด้วย `useSearchParams` แสดงด้วย `authErrorMessage` แล้วลบ `error` ออกจาก URL แบบ `replace`
  - `main.jsx`: ย้าย `<Route path="register">` ไปไว้ข้าง `login` (นอก `PublicLayout`)
  - ลิงก์สมัครแสดงเมื่อ `site.registration === 'open'` เท่านั้น
- [ ] **Step 4: รันแล้วต้องผ่าน** `npm run check` → lint 0 error, warning ≤ 39, vitest ผ่าน, build ผ่าน

### Task 7 [ui-builder]: หน้าตั้งค่า, หน้าบัญชี, ข้อความ 8 ตัว

**Files:**
- Modify: `frontend/src/pages/Auth.jsx` (Account), `frontend/src/pages/admin/Settings.jsx`, `frontend/src/pages/admin/Audit.jsx`
- Test: `frontend/src/pages/Auth.test.jsx` (เพิ่ม)

**Interfaces:**
- Consumes: `user.has_password` จาก `useAuth()` · 409 `NO_PASSWORD` (แสดง `error.message` ถ้าเจอ)

- [ ] **Step 1: เขียนเทสที่ต้องล้มก่อน**
  - `account hides password change for Google-only users`
    - `has_password: false` → ไม่มีช่อง `รหัสผ่านปัจจุบัน` และเห็น `บัญชีนี้เข้าสู่ระบบด้วย Google จึงไม่มีรหัสผ่านให้เปลี่ยน`
    - `has_password: true` → มีฟอร์มและ hint `อย่างน้อย 8 ตัวอักษร`
- [ ] **Step 2: ลงมือ**
  - Settings: `Segmented` เหลือ `[{ value: 'open', label: 'เปิด' }, { value: 'closed', label: 'ปิดรับ' }]`
  - Audit: ป้ายกลุ่ม `auth.` เปลี่ยนจาก `เข้าสู่ระบบไม่สำเร็จ` เป็น `เข้าสู่ระบบ` (เพราะมี `auth.google_link` แล้ว)
  - `grep -rn "12 ตัว" src` ต้องว่าง
- [ ] **Step 3: รันแล้วต้องผ่าน** `npm run check`

### Task 8 [ui-builder]: E2E

**Files:**
- Create: `frontend/e2e/auth.spec.js`
- Modify: `frontend/e2e/login.spec.js` (ให้ตรงหน้าใหม่ · `getByLabel('รหัสผ่าน', { exact: true })` เพราะปุ่ม "แสดงรหัสผ่าน" ก็มีคำนี้)

- [ ] **Step 1: เขียนเทส** mock `/site` เป็น `{ registration: 'open', google_login: true, title: 'mBot2 Maze Ops' }`
  - `login page shows every part`
    - ลิงก์ Google, อีเมล, รหัสผ่าน, ลิงก์ `ลืมรหัสผ่าน?` ไป `/contact`
    - ปุ่ม `เข้าสู่ระบบ`, ลิงก์ไป `/register` และลิงก์ `กลับหน้าแรก`
  - `register page shows every part and blocks mismatched passwords`
    - มีช่องครบและลิงก์ `/terms`, `/privacy`
    - กรอกยืนยันไม่ตรงแล้วกดสร้างบัญชี → เห็นข้อความ และ **ไม่มี** request `POST /api/v1/auth/register` (นับใน `page.route`)
  - `error from Google is shown`: `/login?error=SUSPENDED` → เห็น `บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล`
  - `Google button is hidden when not configured`: `google_login: false`
  - `no horizontal scroll on login and register`: `scrollWidth - clientWidth <= 0` ทั้งสองหน้า
- [ ] **Step 2: รัน** `npm run test:e2e` → ผ่านทั้ง project `desktop` และ `mobile-360`

### Task 9 [qa-reviewer]: ตรวจทั้งชุด

- [ ] **Step 1: รันและแนบผล**
  - `cd backend && npm test`
  - `cd frontend && npm run check`
  - `cd frontend && npm run test:e2e`
- [ ] **Step 2: ตรวจตาม contract**
  - เทียบ redirect ทุกเส้นใน `googleRoutes.js` กับตาราง "ลำดับการตรวจ" และ "กฎของบัญชี" ใน api.md
  - ทั้งสองฝั่งโหลด `docs/contracts/next-path-cases.json` จริง ไม่ได้คัดลอกกรณีไปไว้ในเทส
  - `origin.js` ยกเว้นเฉพาะ `GET /auth/google/callback`
  - `assertSchemaCurrent` ไม่อยู่ใน `openPostgres`
  - Review Focus ทั้ง 5 ข้อมีเทสครอบ
- [ ] **Step 3: ตรวจความลับ**
  - `grep -rn "client_secret\|clientSecret" backend/src` ต้องเจอแค่ใน `config/security.js` และ body ของ `exchangeCode`
  - ไม่มี `console.*` ที่พิมพ์ค่าเหล่านี้
  - frontend ไม่มี `accounts.google.com`, `gstatic` หรือ `fonts.googleapis` ใน `src/`
- [ ] **Step 4: ตรวจหน้าเว็บ**
  - token ใหม่มีทั้งสองธีม
  - ไม่มี hex ใหม่ใน JSX
  - `prefers-reduced-motion` หยุดอนิเมชัน
  - lint warning ≤ 39
- [ ] **Step 5: ตรวจกฎความปลอดภัยของหุ่น** ไม่มีโค้ดใหม่แตะ `/cmd_vel`, launch หรือ shell
- [ ] **Step 6: รายงาน PASS/FAIL** ถ้า FAIL ให้ส่งกลับ builder เจ้าของไฟล์

### Task 10 [lead]: migrate Supabase จริง (หลัง Task 9 PASS เท่านั้น · ผู้ใช้อนุญาตแล้ว 12 ธ.ค. 2569)

ทุกคำสั่งรันใน `backend/` หลัง source nvm
ใช้ `node --env-file=.env` เพื่อให้ Node อ่านค่าเอง **ห้าม** `cat`, `echo`, `source` หรือพิมพ์ `DATABASE_URL` และห้ามเปิด `.env` ดู

- [ ] **Step 1: ทดสอบ migration ใน schema ชั่วคราว** (`test/postgres.test.js` สร้างและลบ `mbot2_test_*` เอง)
  ```bash
  node --env-file=.env --input-type=module -e "process.env.MBOT2_TEST_DATABASE_URL = process.env.DATABASE_URL; await import('./test/postgres.test.js');"
  ```
  ต้องได้: เทส `Supabase integration uses a disposable schema` เป็น `ok` (ไม่ใช่ skip) และ exit code 0
- [ ] **Step 2: เก็บ fingerprint ผู้ใช้เดิม** พิมพ์แค่จำนวนและ hash
  ```bash
  node --env-file=.env --input-type=module -e "import {createHash} from 'node:crypto'; import {openPostgres} from './src/db/postgres.js'; const db = await openPostgres(process.env.DATABASE_URL); const r = (await db.query('SELECT id, email, password_hash, status, role, is_owner FROM users ORDER BY id')).rows; console.log(r.length, createHash('sha256').update(JSON.stringify(r)).digest('hex')); await db.close();"
  ```
- [ ] **Step 3: backup ผ่านระบบของแอปแล้วทดสอบกู้แบบ dry-run**
  ```bash
  node --env-file=.env --input-type=module -e "import {openPostgres} from './src/db/postgres.js'; import {readConfig} from './src/config/security.js'; import {createBackup, testRestore} from './src/system/backups.js'; const c = readConfig(process.env); const db = await openPostgres(c.databaseUrl); const b = await createBackup(db, c.backupDir, 'manual'); console.log(JSON.stringify({ id: b.id, ok: b.ok, file: b.file })); if (b.ok) console.log(JSON.stringify(await testRestore(db, c.backupDir, b.id))); await db.close();"
  ```
  ต้องได้: `ok: true` ทั้งสองบรรทัด ไม่อย่างนั้น **หยุด** แล้วรายงานผู้ใช้
- [ ] **Step 4: รัน 004 บน schema `mbot2`**
  ```bash
  node --env-file=.env --input-type=module -e "import {readFileSync} from 'node:fs'; import {openPostgres, assertSchemaCurrent} from './src/db/postgres.js'; const db = await openPostgres(process.env.DATABASE_URL); await db.exec(readFileSync('migrations/postgres/004_google_login.sql', 'utf8')); await assertSchemaCurrent(db); console.log('004 applied'); await db.close();"
  ```
- [ ] **Step 5: ตรวจผลหลัง migrate**
  - รันคำสั่ง Step 2 ซ้ำ → จำนวนและ hash ต้องเท่าเดิม
  - query `information_schema.columns`: `password_hash.is_nullable = 'YES'` และมี `google_sub`
  - `site_settings.registration` ไม่ใช่ `'"invite"'`
- [ ] **Step 6: ยืนยันว่าผู้ใช้เดิมยังล็อกอินได้**
  - เปิด backend (`npm start` ไม่เปิดซิม) ต้องไม่ล้มที่ `assertSchemaCurrent`
  - ให้ผู้ใช้ล็อกอินด้วยรหัสผ่านเดิม 1 ครั้งที่ `http://127.0.0.1:5173/login` (lead ไม่รู้รหัสผ่านจริง)
  - เทสล็อกอินแบบอัตโนมัติบน schema ที่ migrate แล้วทำไปแล้วใน Step 1
- [ ] **ถ้ามีปัญหา**
  - 004 อยู่ใน transaction ถ้าล้มกลางทางจะไม่มีอะไรเปลี่ยน
  - ถ้าต้องย้อน ให้กู้จาก backup ใน Step 3 ผ่านหน้า `/admin/backups`
  - ห้ามรัน `SET NOT NULL` กลับเองถ้ามีผู้ใช้ Google แล้ว

### Task 11 [ผู้ใช้ + lead]: ทดสอบกับ Google จริง 1 รอบ (หลังผู้ใช้สร้าง OAuth Client ตาม `docs/GOOGLE_SETUP.md`)

- [ ] ผู้ใช้ใส่ค่าใน `backend/.env` เอง แล้วรีสตาร์ต backend → log `Google sign-in: เปิด`
- [ ] สมัครด้วย Google บัญชีใหม่ → เข้า `/console` · `/account` ไม่มีฟอร์มเปลี่ยนรหัสผ่าน
- [ ] ออกจากระบบ แล้วเข้าใหม่ด้วย Google เดิม → เข้าบัญชีเดิม (ไม่มีบัญชีซ้ำในหลังบ้าน)
- [ ] ใช้ Google ที่อีเมลตรงกับบัญชีรหัสผ่านเดิม → ผูกได้ · audit มี `auth.google_link` · **รหัสผ่านเดิมใช้ไม่ได้แล้ว และเครื่องอื่นถูกออกจากระบบ** (กฎใหม่หลัง QA 2026-12-12)
- [ ] กดยกเลิกที่หน้า Google → กลับมา `/login` พร้อม "ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว"
- [ ] ดู URL ปลายทาง, DevTools (Application → Cookies) และ log ของ backend → ไม่มี `code`, token หรือ secret

---

## Self-review (architect)

- **ครอบ spec ครบ:**
  - เป้าหมาย 1–5 → Task 6/7, Task 3, Task 2, Task 2/7, Task 6
  - "สิ่งที่ห้ามเกิด" → Task 3 (ยึดบัญชี, ความลับ, open redirect, ระงับ), Task 6/9 (ไม่มีสคริปต์ภายนอก), Task 1/10 (ผู้ใช้เดิม)
  - เกณฑ์ว่าเสร็จ 1–6 → Task 3, 6–8, 1/10, 11
- **สิ่งที่ plan เพิ่มจาก spec** (เป็นการตัดสินใจของ architect ใน contract)
  - query `entry`
  - รหัส `RATE_LIMITED` ใน `?error=`
  - ข้อยกเว้นของ origin policy
  - `/site` แปลง `invite` เป็น `closed`
  - entry=admin ที่ไม่ใช่ผู้ดูแลกลับไป `/admin/login`
  - ข้อความภาษาไทยของแต่ละรหัส
  - `LEGACY_COLUMN_DEFAULTS.users`
  - ตำแหน่งของ `assertSchemaCurrent`
