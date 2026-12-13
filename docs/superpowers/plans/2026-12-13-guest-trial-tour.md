# ลองใช้แบบ guest + ทัวร์คอนโซล Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ปุ่ม "ลองใช้แบบ guest" ที่ให้ session 2 ชม. โดยไม่มีบัญชี เข้าคอนโซลแบบเดโมได้แต่ server ปฏิเสธซิม/การบันทึกทุกแบบ พร้อมทัวร์สอนในหน้าเชื่อมหุ่น คลิประบบ และหน้าเดโมหลังกดรัน

**Architecture:**
- backend: session guest อยู่ใน `Map` ของ `auth/trials.js` (คุกกี้ `trial`) · `attachUser` ตั้ง `req.trial` โดย `req.user` ยัง null → ทุก `requirePerm`/`requireLogin` ปฏิเสธเองและตอบ 403 `TRIAL_NOT_ALLOWED` · นับ `daily_visits.trials` / `trial_signups` ผ่าน `bumpDailyVisit` (จาก plan dashboard) · `users.tour_done_at` (migration 007) + `POST /me/tour/done`
- frontend: `AuthProvider` รู้จัก `trial` · guard `RequireConsole` · `TelemetryProvider` ไม่ต่อ WS ในโหมด guest และเสียบ**ข้อมูลตัวอย่างแบบนิ่ง** (`lib/trialSample.js`, shape เดียวกับ snapshot จริง, ติดป้าย "ข้อมูลตัวอย่าง") · ปุ่มรันของ guest เป็น timer ฝั่งหน้าเว็บแล้วไป `/console/demo` · `ui/Tour.jsx` ทำเอง + `features/console/ConsoleTour.jsx` (วางใน ConsoleLayout ทัวร์ 11 ขั้นข้ามหน้าเชื่อมหุ่น → หน้าควบคุม)

**Tech Stack:** Express 5, node:test, `ws` (มีแล้ว) · React 19, Vitest + Testing Library, Playwright

**Spec:** `docs/superpowers/specs/2026-12-13-guest-trial-tour-design.md` · contract: `docs/api.md` ส่วน "ลองใช้แบบ guest และทัวร์คอนโซล (2026-12-13)" · `docs/data-model.md` ส่วน "users.tour_done_at: migration 007" · `docs/roles-permissions.md` กฎข้อ 9–10

## Global Constraints

- **ต้องทำหลัง plan `2026-12-13-owner-dashboard.md` Task 2** (ใช้ `bumpDailyVisit` จาก `src/db/visits.js` และ migration 006 ต้องมีก่อน 007) · งาน UI เริ่มขนานได้ทันที
- ห้าม commit / push / สร้าง branch · ห้ามเพิ่ม dependency (รวม library ทัวร์) · ห้ามเปิดซิมจริง · ห้ามแตะ `backend/.env`, `backend/data/`, `backend/backups/`
- **ความปลอดภัยของหุ่น (critical):** guest ห้ามทำให้ runner/recorder/simReset ถูกเรียก · หน้าเว็บโหมด guest ห้ามเรียก `/api/v1/sim/*`, `/mission/*`, `/telemetry/*`, เปิด WS · ห้าม publish อะไรจาก backend
- ค่าคงที่: `TRIAL_COOKIE = 'trial'` · `TRIAL_TTL_MS = 7200000` (ไม่ต่ออายุ) · `TRIAL_MAX_ACTIVE = 1000` · rate limit `trial-ip` 5 ครั้ง/3600000 ms · `tour-user` 20 ครั้ง/900000 ms · ดีเลย์ปุ่มรัน guest 1500 ms · sessionStorage key `mbot2.tour_done` ค่า `'1'`
- รหัส error ใหม่: 403 `TRIAL_NOT_ALLOWED` message `โหมด guest ทำสิ่งนี้ไม่ได้ สมัครสมาชิกเพื่อใช้งานจริง`
- ไม่มีคุกกี้ guest + ไม่ได้ล็อกอิน → ต้องได้ 401 `UNAUTHENTICATED` เหมือนเดิม
- ไม่เขียน audit สำหรับ trial/tour · คุกกี้/token ห้ามลง log, audit, DOM
- migration ใหม่ `007_tour_done.sql` เท่านั้น ห้ามแก้ 001–006
- UI คำว่า "guest" กับบทบาทใหม่ ไม่ใช้ "ทดลอง" (ชนกับ "ทดลองครั้งที่ X") · ข้อความไทยตรงตาม spec ข้อ 7 · ใช้ `src/ui` + tokens เท่านั้น · ห้ามเพิ่ม lint warning
- Node ใน WSL: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"`

## Review Focus

1. **คุกกี้ `sid` ที่หมดอายุ + คุกกี้ `trial` ที่ยังใช้ได้ ในเบราว์เซอร์เดียวกัน**: ต้องเป็น guest (ไม่ใช่ 401 วนไปหน้า login) และ WS ยังปฏิเสธ → เทสใน Task 1 ขั้น 1
2. **login/สมัครระหว่างเป็น guest**: response ต้องมีทั้ง `sid` และ `trial=…Max-Age=0` (เปลี่ยน `res.set` → `res.append`) และ session สมาชิกใช้ได้ทันที → เทสใน Task 3 ขั้น 1
3. **guest ออกจากหน้าเชื่อมหุ่นก่อนครบ 1.5 วินาที**: timer ต้องถูกยกเลิก ไม่ navigate ทีหลัง → เทสใน Task 6 ขั้น 1
4. **ทัวร์ที่จอ 360px และ target อยู่ล่างจอ (ปุ่มหยุดทุกตัวใน `.cnav`)**: popover ไม่บังช่องส่องและปุ่มไม่ล้นจอ → เทสใน Task 8 (Playwright 360px ตรวจ bounding box)
5. **session guest หมดเวลาขณะอยู่ในคอนโซล**: ต้องพาไป `/login` พร้อมข้อความหมดเวลา ไม่ค้างหน้าว่าง → เทสใน Task 5 ขั้น 1

## ลำดับและการทำขนาน

```
(plan dashboard Task 2 เสร็จ)
  └► Task 1 (trial store + middleware + robot-safety) ─► Task 2 (/auth/trial, /me) ─► Task 3 (สมัคร/ล็อกอิน) ─► Task 4 (tour_done_at) ─┐
Task 5 (UI auth/guard/console mode) ─► Task 5A (ข้อมูลตัวอย่าง) ─► Task 6 (รัน guest + เดโม + คลิป) ─► Task 7 (ทัวร์) ─► Task 8 (e2e) ──────────────────────────┤
                                                                                                                                       └► Task 9 (QA opus)
```
- backend 1→4 เรียงกันเพราะแตะ `auth/routes.js`, `auth/middleware.js`, `db/*` ร่วมกัน
- UI 5→5A→6→7→8 เรียงกันเพราะแตะ `Connect.jsx`, `ConsoleLayout.jsx`, `Control.jsx` ร่วมกัน · ทำขนานกับ backend ทั้งหมด (mock `/api`)
- **Task 5A แก้ `pages/console/Control.jsx` ซึ่ง plan dashboard Task 5 (`resultInfo`) ก็แก้ → ทำ 5A หลัง plan dashboard Task 5 เสร็จ**

---

### Task 1: [backend-builder] trial store + middleware + เทสความปลอดภัยของหุ่น (critical)

**Files:**
- Create: `backend/src/auth/trials.js`, `backend/test/trial.test.js`, `backend/test/trial-robot-safety.test.js`
- Modify: `backend/src/auth/middleware.js`, `backend/src/auth/permissions.js`, `backend/src/app.js`

**Interfaces:**
- Produces:
  - `TRIAL_COOKIE`, `TRIAL_TTL_MS`, `TRIAL_MAX_ACTIVE`, `createTrialStore({ now, ttlMs, maxActive }) → { create(): { token, expires_at } | null, find(token): { expires_at } | null, revoke(token): void, size(): number }`, `trialCookie(token, secure) → string`, `clearedTrialCookie(secure) → string` (ค่าตาม spec ข้อ 4.1)
  - `attachUser(db, trials)` ตั้ง `req.trial` · `requirePerm`/`requireLogin` → 403 `TRIAL_NOT_ALLOWED` เมื่อ `!req.user && req.trial`
  - `ROLE_PERMISSIONS.trial = []` (frozen)
  - `createApp({ trials = createTrialStore() })` และคืน `trials` ใน object ที่ return (ให้เทสสร้าง session ได้)

- [ ] **Step 1: เขียนเทสที่ล้ม**
```js
// test/trial.test.js — store
test('create/find/revoke', ...)                  // find(token).expires_at === create().expires_at; revoke → find null
test('expires after 2 hours with a fake clock', ...)   // now += 7200000 → find null
test('refuses when maxActive reached', ...)      // maxActive 2 → third create() === null; after expiry → create ok
test('rejects malformed tokens', ...)            // find(''), find('x'.repeat(200)), find(123) → null
test('cookie strings', ...)                      // trialCookie('t', true) === 'trial=t; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200; Secure'
// test/trial-robot-safety.test.js — fake runner/simReset นับจำนวนครั้งที่ถูกเรียก (แบบ test/sim-reset-api.test.js)
const { token } = t.app.trials.create(); const cookie = `trial=${token}`;
for (const [method, path, body] of [
  ['POST','/api/v1/sim/build',{}], ['POST','/api/v1/sim/start',{ count: 2, world: 'Map1', build: false, headless: true }],
  ['POST','/api/v1/sim/reset',{ save: false }], ['POST','/api/v1/sim/stop',{}], ['POST','/api/v1/sim/stop?wait=1',{}],
  ['POST','/api/v1/sim/preview',{ count: 2, world: 'Map1', build: false, headless: true }],
  ['GET','/api/v1/sim/state'], ['GET','/api/v1/sim/worlds'], ['GET','/api/v1/mission/current'],
  ['POST','/api/v1/mission/save',{ map_name: null }], ['POST','/api/v1/mission/discard',{}], ['GET','/api/v1/missions'],
  ['PUT','/api/v1/me/robot-prefs',{}], ['POST','/api/v1/lessons/1/progress',{}], ['PATCH','/api/v1/me',{ display_name: 'x' }],
  ['GET','/api/v1/telemetry/health'], ['GET','/api/v1/admin/dashboard'],
]) test(`guest ${method} ${path} → 403 TRIAL_NOT_ALLOWED`, ...)   // status 403, body.error.code 'TRIAL_NOT_ALLOWED'
test('guest never reaches the simulator', ...)   // หลังยิงทุกตัว: runner.calls.build/start/stop === 0, simReset.calls === 0,
                                                  // COUNT(*) audit_log และ missions เท่าก่อนเริ่ม
test('guest cookie alone cannot open the telemetry socket', ...)   // openSocket(cookie) (แบบ test/api.test.js) → status 401
test('expired sid plus valid trial is still a guest', ...)          // Cookie: 'sid=<revoked>; trial=<valid>' → POST /sim/start 403 TRIAL_NOT_ALLOWED
test('no cookie keeps 401 UNAUTHENTICATED', ...)                   // POST /sim/start ไม่มีคุกกี้ → 401 UNAUTHENTICATED
```
(test client ใน `helpers.js` เก็บคุกกี้ได้ตัวเดียว · เทสนี้ส่ง header `Cookie` เองด้วย `fetch`)
- [ ] **Step 2: รัน** `cd backend && node --test test/trial.test.js test/trial-robot-safety.test.js` → FAIL
- [ ] **Step 3: เขียน `trials.js`, แก้ middleware/permissions/app.js** · `parseCookies` จาก `http.js` อ่านคุกกี้ `trial`
- [ ] **Step 4: รัน** สองไฟล์ข้างบน + `node --test test/security.test.js test/api.test.js test/sim.test.js test/sim-reset-api.test.js` → PASS

---

### Task 2: [backend-builder] `POST/DELETE /auth/trial`, `/me.trial`, `/admin/roles`

**Files:**
- Modify: `backend/src/auth/routes.js`, `backend/src/admin/routes.js` (`/roles`), `backend/test/trial.test.js`, `backend/test/admin.test.js` (assert roles)

**Interfaces:**
- Consumes: store ของ Task 1 (ส่งเข้า `createAuthRouter(db, { …, trials })`) · `bumpDailyVisit(db, 'trials')` จาก `src/db/visits.js` · `getSettings`
- Produces: endpoint ตาม api.md · `GET /me` → `{ user, permissions, trial }` · `/admin/roles` key `['guest','trial','member','admin','owner']`

- [ ] **Step 1: เขียนเทสที่ล้ม** (ต่อท้าย `trial.test.js`)
```js
test('POST /auth/trial creates a 2h guest session and counts it', ...)
  // 201; body deepEqual { user: null, permissions: [], trial: { expires_at: <ISO> } }
  // set-cookie matches /^trial=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=7200$/
  // GET /me (with cookie) .trial.expires_at === same; daily_visits.trials for thaiDay() === 1
test('repeat with a live cookie returns the same session without counting', ...)   // 200; trials still 1
test('sixth new guest from one IP in an hour is 429', ...)   // 5 × 201 (no cookie) then 429 RATE_LIMITED + Retry-After
test('logged-in user gets 409; maintenance gets 503', ...)
test('DELETE /auth/trial clears the guest', ...)   // 204; set-cookie 'trial=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'; GET /me .trial === null
test('/me has trial: null for members and anonymous', ...)
test('full store answers 429', ...)               // createApp({ trials: createTrialStore({ maxActive: 0 }) })
```
- [ ] **Step 2: รัน** `node --test test/trial.test.js` → FAIL
- [ ] **Step 3: เขียน route** ตามลำดับเงื่อนไข spec ข้อ 4.4 (409 → 200 เดิม → 503 → rate limit → create → bump (ล้ม = revoke แล้ว throw) → 201)
- [ ] **Step 4: รัน** `node --test test/trial.test.js test/admin.test.js test/auth.test.js` → PASS

---

### Task 3: [backend-builder] guest สมัคร/ล็อกอิน: นับ `trial_signups` และเพิกถอน guest

**Files:**
- Modify: `backend/src/auth/routes.js` (login), `backend/src/auth/signupRoutes.js` (complete), `backend/src/auth/googleRoutes.js` (callback), `backend/test/trial.test.js`

**Interfaces:**
- Consumes: `req.trial`, store `revoke`, `clearedTrialCookie`, `bumpDailyVisit(db, 'trial_signups')`
- Produces: ตาราง spec ข้อ 4.6 · ทุกที่ที่ตั้งคุกกี้ session ใช้ `res.append('Set-Cookie', …)`

- [ ] **Step 1: เขียนเทสที่ล้ม**
```js
test('email sign-up during a guest session counts a conversion', ...)
  // ใช้ fakeMailer + codeFrom (helpers.js) ทำ send-code → verify-code → complete โดยส่ง Cookie: trial=<token>
  // complete 201; set-cookie headers (getSetCookie()) include /^sid=/ and /^trial=; .*Max-Age=0/
  // daily_visits.trial_signups === 1; trials.find(token) === null; GET /me with new sid → user not null
test('sign-up without a guest cookie does not count', ...)    // trial_signups 0
test('login with a guest cookie revokes it without counting', ...)   // 200; trial_signups 0; trials.find(token) null; both cookies set
test('Google account creation with a guest cookie counts', ...)     // fakeGoogle (helpers.js) + Cookie 'oauth…; trial=…' → trial_signups 1
test('a failing visit counter does not block sign-up', ...)         // ฉีด db ที่ daily_visits ถูก DROP → complete ยัง 201
```
- [ ] **Step 2: รัน** `node --test test/trial.test.js` → FAIL
- [ ] **Step 3: แก้สามไฟล์** · `bumpDailyVisit` ล้ม → `console.error('Trial signup count failed:', error.code || error.name)` แล้วทำต่อ
- [ ] **Step 4: รัน** `node --test test/trial.test.js test/signup.test.js test/google.test.js test/auth.test.js test/qa-auth-google.test.js test/qa-signup-otp.test.js` → PASS

---

### Task 4: [backend-builder] `users.tour_done_at` (migration 007) + `POST /me/tour/done`

**Files:**
- Create: `backend/migrations/postgres/007_tour_done.sql`, `backend/test/tour.test.js`
- Modify: `backend/src/db/schema.sql`, `backend/src/db/index.js` (`additions.users`), `backend/src/db/postgres.js` (`assertSchemaCurrent` รายการที่ 4), `backend/src/system/backups.js` (`LEGACY_COLUMN_DEFAULTS.users.tour_done_at = null`), `backend/src/auth/users.js` (`publicUser` + `markTourDone(db, userId) → Promise<user>`), `backend/src/auth/routes.js`, `backend/test/postgres.test.js`, `backend/test/backup-migrations.test.js`

**Interfaces:**
- Produces: `markTourDone(db, userId)` รัน `UPDATE users SET tour_done_at = ? WHERE id = ? AND tour_done_at IS NULL` แล้วคืนผู้ใช้ล่าสุด · user object มี `tour_done_at`

- [ ] **Step 1: เขียนเทสที่ล้ม** `test/tour.test.js`
```js
test('new users start with tour_done_at null', ...)      // GET /me .user.tour_done_at === null
test('POST /me/tour/done sets the time once', ...)       // 200 .user.tour_done_at ISO; second call same value
test('tour needs login; guests get TRIAL_NOT_ALLOWED', ...)   // anonymous 401; trial cookie 403 TRIAL_NOT_ALLOWED
test('tour is rate limited', ...)                        // 21st call in 15 min → 429
```
- `backup-migrations.test.js`: snapshot ผู้ใช้ที่ไม่มีคอลัมน์ `tour_done_at` กู้คืนได้ (= null)
- `postgres.test.js`: assert ไฟล์สุดท้าย `007_tour_done.sql` · ก่อน 007 `assertSchemaCurrent` reject `/migration 007/` · รัน 007 สองครั้ง · ผู้ใช้ที่สร้างก่อน 007 ได้ `tour_done_at` null
- [ ] **Step 2: รัน** `node --test test/tour.test.js test/backup-migrations.test.js` → FAIL
- [ ] **Step 3: schema/migration/route** ตาม data-model.md ส่วน migration 007 ทุกบรรทัด
- [ ] **Step 4: รัน** `node --test test/tour.test.js test/backup-migrations.test.js test/db.test.js test/profile.test.js` → PASS
- [ ] **Step 5: รันชุดเต็ม** `cd backend && npm test` → fail 0 · แนบจำนวน tests/pass/skip

---

### Task 5: [ui-builder] auth state, guard, คอนโซลโหมด guest, ปุ่ม guest

**Files:**
- Create: `frontend/src/features/auth/TrialEntry.jsx`, `frontend/src/features/console/TrialGate.jsx`
- Modify: `frontend/src/lib/AuthProvider.jsx`, `frontend/src/lib/AuthProvider.test.jsx`, `frontend/src/lib/auth.jsx` (`ROLE_LABEL.trial`), `frontend/src/lib/TelemetryProvider.jsx`, `frontend/src/layouts/guards.jsx`, `frontend/src/layouts/guards.test.jsx`, `frontend/src/layouts/ConsoleLayout.jsx`, `frontend/src/main.jsx`, `frontend/src/pages/Auth.jsx`, `frontend/src/pages/console/History.jsx`, `frontend/src/pages/console/MissionDetail.jsx`

**Interfaces:**
- Consumes: api.md `POST/DELETE /auth/trial`, `GET /me.trial`
- Produces (useAuth): `trial: { expires_at } | null`, `trialExpired: boolean`, `isTrial: boolean`, `startTrial(): Promise<void>`, `endTrial(): Promise<void>` · `RequireConsole()` ใน `guards.jsx` · telemetry `connection === 'trial'` · `TrialEntry()` · `TrialGate({ title, children })`

- [ ] **Step 1: เขียนเทสที่ล้ม**
```jsx
// AuthProvider.test.jsx
it('startTrial stores the guest session', ...)        // api POST /auth/trial → {user:null,permissions:[],trial:{expires_at}} → isTrial true
it('expiry refreshes /me and flags trialExpired', ...) // vi.useFakeTimers; expires_at = now+1000 → advance 2000 → /me returns trial null → trialExpired true
it('login clears trial', ...)                          // login() → trial null
// guards.test.jsx
it('RequireConsole lets a guest in', ...)              // auth { user:null, isTrial:true } → renders child
it('RequireConsole sends anonymous to /login', ...)
it('RequireConsole sends an expired guest to /login with trialExpired state', ...)
it('RequireConsole lets a member with console.view in', ...)
```
- [ ] **Step 2: รัน** `cd frontend && npx vitest run src/lib/AuthProvider.test.jsx src/layouts/guards.test.jsx` → FAIL
- [ ] **Step 3: เขียนโค้ด**
  - `TelemetryProvider`: guest → ไม่สร้าง `WebSocket` · `connection: 'trial'` · `sample: true` (ข้อมูลตัวอย่างเสียบใน Task 5A ระหว่างนี้ใช้ `EMPTY_SNAPSHOT`) · สมาชิก `sample: false`
  - `ConsoleLayout`: `LinkStatus` + `ConsoleBanners` ตาม spec ข้อ 7.4 (ข้อความตรงตัว) · `<nav className="cnav" data-tour="nav">` · ปุ่ม `.estop` ใส่ `data-tour="stop-all"`
  - `main.jsx`: route `console` ใช้ `RequireConsole` · `ConsoleHome` guest → `/console/connect` (route `console/demo` ทำใน Task 6)
  - `TrialEntry` ใน `/login` (ไม่ใช่ admin) และ `/register` ตาม spec ข้อ 7.10 · Notice หมดเวลาเมื่อ `location.state?.trialExpired`
  - `History`, `MissionDetail`: `isTrial` → `TrialGate` (ไม่ render ส่วนที่เรียก API)
- [ ] **Step 4: รัน** เทสขั้น 1 + `npx vitest run src/lib src/layouts` → PASS

---

### Task 5A: [ui-builder] ข้อมูลตัวอย่างแบบนิ่งในคอนโซล guest

**Files:**
- Create: `frontend/src/lib/trialSample.js`, `frontend/src/lib/trialSample.test.js`, `frontend/src/pages/console/Control.test.jsx`
- Modify: `frontend/src/lib/TelemetryProvider.jsx`, `frontend/src/pages/console/Control.jsx` (ป้าย + `data-tour="robots"`, `"map"`, `"log"`), `frontend/src/pages/console/Team.jsx` (Notice), `frontend/src/features/console/RobotPicker.jsx` (ถ้าต้องรับ `data-tour` ผ่าน props)

**Interfaces:**
- Consumes: shape ของ snapshot จริง: `backend/src/missions/mapModel.js` `buildMap` (อ่านอย่างเดียว ห้ามแก้), sim/mission object ใน api.md ส่วน "ซิม คอนโซลสด และรีเซ็ตซิม", log item `{ id, at, ns, level, msg }`
- Produces: `trialSample(now = Date.now()) → { health, sim, mission, map, logs }` ตาม spec ข้อ 7.11 · context value มี `sample: boolean`

- [ ] **Step 1: เขียนเทสที่ล้ม**
```js
// trialSample.test.js
it('matches the live snapshot shape', ...)   // Object.keys(map).sort() deepEqual ['all_goals_found','corners','dead_ends','frame','goal','goal_count','goals','junctions','open_stubs','paths','robots','start','version']
                                             // Object.keys(sample.map.robots) deepEqual ['mbot1','mbot2','mbot3']; robots.* มี x, y, heading, state
                                             // sim.state 'idle'; mission.phase 'recording'; mission.robot_count 3; map.goal null
it('stays still and has no randomness', ...) // trialSample(1e12) deepEqual trialSample(1e12)
it('has a few Thai log lines', ...)          // logs.length 6–8; ทุกตัวมี id, at (ISO), ns, level ∈ info/ok/warn, msg
it('half-explored maze', ...)                // จุดใน paths รวม 20–30; junctions 4–6; dead_ends 2–3; พิกัดทุกจุดเป็นพหุคูณของ 0.5 ภายใน 0..3
```
```jsx
// Control.test.jsx (render ผ่าน TelemetryProvider จริง + useAuth mock { user: null, isTrial: true, can: () => false }, global WebSocket = vi.fn())
it('shows the labelled sample instead of an empty console', ...)
  // getByText('ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง'); getAllByText('ตัวอย่าง').length >= 2 (แผนที่ + Log)
  // การ์ดหุ่น 3 ใบ (MBOT-1..3); มี log 'เจอทางตัน…' ; ไม่มีข้อความ Gate ไม่มีภารกิจ
  // getByRole('button', { name: 'จบภารกิจ' }) disabled; expect(WebSocket).not.toHaveBeenCalled(); api ไม่ถูกเรียก
it('members never see sample labels', ...)   // telemetry ของสมาชิก (sample false) → queryByText('ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง') null
```
- [ ] **Step 2: รัน** `npx vitest run src/lib/trialSample.test.js src/pages/console/Control.test.jsx` → FAIL
- [ ] **Step 3: เขียนโค้ด** ตาม spec ข้อ 7.11 (ข้อความป้ายตรงตัว) · ข้อมูลสร้างครั้งเดียวตอน mount ไม่มี timer · Team ใส่ Notice เมื่อ `sample`
- [ ] **Step 4: รัน** ไฟล์เทสขั้น 1 + `npx vitest run src/pages/console src/lib` → PASS

---

### Task 6: [ui-builder] ปุ่มรันของ guest + หน้าเดโม + คลิประบบ

**Files:**
- Create: `frontend/src/pages/console/Demo.jsx`, `frontend/src/pages/console/Demo.test.jsx`, `frontend/src/pages/console/Connect.test.jsx`, `frontend/src/features/console/SystemClips.jsx`, `frontend/src/features/console/clips.js`, `frontend/public/tour/.gitkeep`
- Modify: `frontend/src/pages/console/Connect.jsx`, `frontend/src/main.jsx` (route `console/demo`), `frontend/src/styles/components.css`

**Interfaces:**
- Consumes: `useAuth().isTrial`, `useSite().site.registration`
- Produces: `CLIPS` (3 รายการตาม spec ข้อ 7.8) · `ClipPlayer({ file, title, text, autoPlay = false })` · `SystemClips()` (การ์ด `data-tour="clips"`) · `Demo()` · ใน Connect: `data-tour` = `sim-count`, `sim-world`, `sim-options`, `sim-run`, `progress`

- [ ] **Step 1: เขียนเทสที่ล้ม**
```jsx
// Connect.test.jsx (mock api, useAuth isTrial true, TelemetryContext ค่าว่าง, MemoryRouter + route /console/demo)
it('guest run never calls the API and opens the demo after 1.5s', ...)
  // vi.useFakeTimers(); click 'รันซิม 2 ตัว' → getByText('กำลังเปิดซิม…'); expect(api).not.toHaveBeenCalled()
  // advance 1499 → ยังไม่ไป; advance 1 → อยู่ที่ /console/demo; expect(api).not.toHaveBeenCalled()
it('guest leaving early cancels the timer', ...)      // unmount ก่อน 1500 → advance 2000 → ไม่ navigate, ไม่มี warning
it('guest sees fixed worlds and no command preview', ...)   // ไม่มีปุ่ม 'ดูคำสั่งที่จะรัน'; มีตัวเลือก 'Map1_Walled'
it('members still call /sim/worlds', ...)
// Demo.test.jsx
it('says it is a demo', ...)                          // 'เดโม · ไม่ได้รันซิมจริง', 'นี่คือสิ่งที่จะเกิดขึ้นเมื่อคุณรันจริง'
it('shows text when the clip file is missing', ...)   // fireEvent.error(video) → 'ยังไม่มีคลิป "รันซิมจนหุ่นเริ่มวิ่ง"'
it('hides sign-up when registration is closed', ...)  // ไม่มีปุ่ม 'สมัครสมาชิก'; มี 'ตอนนี้ปิดรับสมัครชั่วคราว'
it('does not autoplay under reduced motion', ...)     // matchMedia mock → video.autoplay false
// SystemClips (ใน Demo.test.jsx หรือไฟล์ของตัวเอง)
it('loads no video until a clip is opened', ...)      // container.querySelector('video') === null → click 'เปิดคลิป: …' → video src '/tour/control.mp4', muted, loop, playsInline
```
- [ ] **Step 2: รัน** `npx vitest run src/pages/console/Connect.test.jsx src/pages/console/Demo.test.jsx` → FAIL
- [ ] **Step 3: เขียนโค้ด** ตาม spec ข้อ 7.6–7.8 (ข้อความตรงตัว) · timer เก็บใน ref และ `clearTimeout` ตอน unmount
- [ ] **Step 4: รัน** ไฟล์เทสขั้น 1 → PASS

---

### Task 7: [ui-builder] ทัวร์ (`ui/Tour.jsx` + `ConsoleTour`)

**Files:**
- Create: `frontend/src/ui/Tour.jsx`, `frontend/src/ui/Tour.test.jsx`, `frontend/src/features/console/ConsoleTour.jsx`, `frontend/src/features/console/ConsoleTour.test.jsx`, `frontend/src/features/console/consoleTour.js`
- Modify: `frontend/src/ui/index.js` (export `Tour`), `frontend/src/layouts/ConsoleLayout.jsx` (วาง `<ConsoleTour />` ในแถวหัวคอนโซลข้าง `LinkStatus`), `frontend/src/lib/AuthProvider.jsx` (`markTourDone(): Promise<void>` → `POST /me/tour/done` แล้ว `update(me)`), `frontend/src/styles/components.css`

**Interfaces:**
- Produces: `Tour({ steps: Array<{ target, title, body, page? }>, onStep?(step), onClose(reason: 'done'|'skip') })` (หา target ไม่เจอ → รอด้วย rAF ≤ 1000 ms แล้วข้าม) · `TOUR_STEPS` (11 ขั้นพร้อม `page` ตาม spec ข้อ 7.9 ข้อความตรงตัว) · `ConsoleTour()` (render ปุ่ม `ดูทัวร์อีกครั้ง` + Modal ถาม + Tour · `onStep` → `navigate(step.page)` เมื่อไม่ตรงหน้า · ถามอัตโนมัติเฉพาะที่ `/console/connect`) · `useAuth().markTourDone()`
- Consumes: `Modal`, `Button` จาก `src/ui` · `useAuth` (`user`, `isTrial`, `markTourDone`) · `useTelemetry().sim.state`

- [ ] **Step 1: เขียนเทสที่ล้ม**
```jsx
// Tour.test.jsx (render ปุ่มที่มี data-tour="a" และ "c" แต่ไม่มี "b")
it('skips missing targets after waiting 1s', ...)       // fake timers; steps a,b,c → '1 / 3' → 'ถัดไป' → advance 1000 → ข้าม b → ส่อง c พร้อมปุ่ม 'เสร็จ'
it('waits for a target that appears late', ...)          // ขั้น b: เพิ่ม element data-tour="b" หลัง 300 ms → ส่อง b ไม่ข้าม
it('calls onStep before each step', ...)                 // onStep ได้ step a แล้ว step b ตามลำดับ
it('Esc skips', ...)                                    // keyDown Escape → onClose('skip')
it('arrows move and last step finishes', ...)          // ArrowRight, ArrowLeft, ArrowRight → click 'เสร็จ' → onClose('done')
it('back is disabled on the first step', ...)
it('focus stays in the dialog and returns after close', ...)   // role dialog aria-modal true; activeElement in dialog; หลังปิด focus กลับปุ่มเดิม
// ConsoleTour.test.jsx
it('asks a member who has not seen the tour', ...)      // user.tour_done_at null → 'ให้พาดูคอนโซลไหม'
it('skip marks done on the server', ...)                // click 'ข้าม' → markTourDone called once
it('does not ask when tour_done_at is set', ...)
it('guest uses sessionStorage, not the API', ...)       // isTrial → click 'ข้าม' → sessionStorage['mbot2.tour_done'] === '1'; markTourDone not called
it('does not ask while a sim is active', ...)           // sim.state 'running'
it('replay starts the tour without asking or saving', ...)   // click 'ดูทัวร์อีกครั้ง' → dialog ขั้น 1 ทันที; markTourDone not called
it('step 8 moves to the control page', ...)             // MemoryRouter; ถัดไป 7 ครั้ง → location.pathname === '/console/control'
it('only asks on the connect page', ...)                // เริ่มที่ /console/control → ไม่มี 'ให้พาดูคอนโซลไหม'
```
- [ ] **Step 2: รัน** `npx vitest run src/ui/Tour.test.jsx src/features/console/ConsoleTour.test.jsx` → FAIL
- [ ] **Step 3: เขียนโค้ด** ตาม spec ข้อ 7.9 (z-index 90/91/92 · `box-shadow: 0 0 0 100vmax var(--overlay)` · popover ≤ 480px ติดขอบ · `@media (prefers-reduced-motion: reduce)` ไม่มี transition · scroll `auto` เมื่อ reduced) · CSS ใหม่ใช้ `var(--…)` เท่านั้น
- [ ] **Step 4: รัน** ไฟล์เทสขั้น 1 → PASS · `npm run check` → ผ่าน, lint warning ไม่เพิ่ม

---

### Task 8: [ui-builder] e2e โหมด guest + ทัวร์ (desktop + 360px)

**Files:**
- Create: `frontend/e2e/guest-trial.spec.js`

**Interfaces:**
- Consumes: mock `/api` แบบ `e2e/console-reset.spec.js` · ไม่มี backend จริง

- [ ] **Step 1: เขียนเทส**
```js
test('guest tries the console without touching the simulator', async ({ page }) => {
  const simCalls = []; page.on('request', (r) => { if (r.url().includes('/api/v1/sim/')) simCalls.push(r.url()); });
  // mock: GET /me → anonymous จนกว่า POST /auth/trial → แล้ว /me คืน trial
  // /login → click 'ลองใช้แบบ guest' → expect URL /console/connect → 'คุณกำลังใช้แบบ guest'
  // dialog 'ให้พาดูคอนโซลไหม' → 'เริ่มสอน' → กด 'ถัดไป' 10 ครั้ง → 'เสร็จ' (11 ขั้น)
  //   ขั้นที่ 8: URL /console/control · เห็น 'ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง' · แผนที่มีหุ่น 3 ตัว (svg circle ของหุ่น) · มี log ตัวอย่าง
  //   ทุกขั้น: popover boundingBox อยู่ในหน้าจอทั้งกล่อง (x ≥ 0, x+width ≤ viewport.width, y ≥ 0, y+height ≤ viewport.height)
  //   ขั้น 'หยุดทุกตัว': popover ไม่ทับ boundingBox ของ .estop
  // กดแท็บ 'เชื่อมหุ่น' → click 'รันซิม 2 ตัว' → 'กำลังเปิดซิม…' → URL /console/demo → 'เดโม · ไม่ได้รันซิมจริง'
  // expect(simCalls).toEqual([]); ไม่มี WebSocket ไป /ws/telemetry (page.on('websocket'))
});
test('Esc skips the tour and it does not come back in the same tab', ...)
```
- [ ] **Step 2: รัน** `cd frontend && npm run test:e2e -- e2e/guest-trial.spec.js` → PASS ทั้ง desktop และ 360px
- [ ] **Step 3: รันชุดเต็ม** `npm run check && npm run test:e2e` → ผ่านทั้งหมด

---

### Task 9: [qa-reviewer] ตรวจรอบเดียว (**`model: opus`**: auth + migration + ความปลอดภัยของหุ่น)

**Files:** อ่าน diff ของ Task 1–8 และ 5A · เขียนได้เฉพาะไฟล์เทส

- [ ] ตรวจเกณฑ์ spec ข้อ 10 ครบ (backend 1–9, frontend 1–8 รวม 5a/5b)
- [ ] ข้อมูลตัวอย่าง: key ตรง `buildMap` · ป้าย `ข้อมูลตัวอย่าง` เห็นทุกหน้าที่มีหุ่น · ไม่มีปุ่มควบคุมที่กดได้ · ไม่มี WebSocket/API
- [ ] ยิงเองด้วยคุกกี้ guest: `POST /sim/start`, `POST /sim/stop`, `POST /sim/reset`, `GET /sim/state` → 403 `TRIAL_NOT_ALLOWED` และ fake runner ไม่ถูกเรียก
- [ ] grep: ทุก route ใน `src/sim/routes.js`, `src/missions/routes.js`, `src/modules/telemetry/routes.js` มี `requirePerm` (ไม่มี route ไหนเช็ก `req.user` เองแบบปล่อยผ่านเมื่อ null)
- [ ] grep หน้าเว็บ: เส้นทางโหมด guest ใน `Connect.jsx` ไม่มี `api(` ก่อน `navigate('/console/demo')` · `TelemetryProvider` ไม่สร้าง WebSocket เมื่อ guest
- [ ] คุกกี้: `HttpOnly; SameSite=Lax; Max-Age=7200` · ไม่มี token ใน log/audit · login/สมัครส่งทั้ง `sid` และ `trial=…Max-Age=0`
- [ ] `007_tour_done.sql` ตรง data-model.md · ไม่แก้ 001–006
- [ ] รัน `cd backend && npm test` และ `cd frontend && npm run check && npm run test:e2e` แนบตัวเลข · รายงาน ≤ 40 บรรทัด
