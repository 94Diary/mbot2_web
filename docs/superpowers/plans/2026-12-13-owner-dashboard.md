# Dashboard เจ้าของระบบ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หน้า `/admin` สำหรับเจ้าของระบบ: แถบสุขภาพระบบ, ต้องจัดการ, KPI เทียบช่วงก่อน, กราฟคนเข้าต่อวัน (สมาชิก/guest), ลำดับการใช้ซิม, ความปลอดภัย, กิจกรรมสำคัญ และส่งออก CSV พร้อมแก้บั๊ก ก/ข/ค

**Architecture:**
- backend: ย้ายการอ่านสุขภาพระบบไป `system/health.js` ใช้ร่วมกับ `/admin/system` · ตารางใหม่ `daily_visits` (migration 006) เขียนผ่าน `db/visits.js` · `admin/dashboard.js` เขียนใหม่เป็น 9 คิวรี aggregate รันด้วย `Promise.all` · `src/csv.js` กัน CSV injection ใช้ทั้ง dashboard และ audit
- frontend: `Dashboard.jsx` เขียนใหม่ตาม contract · `SystemStatus` แสดงจาก `health` · `resultInfo()` แทน `RESULT[...]`

**Tech Stack:** Express 5, node:test, node:sqlite, pg · React 19, Vitest + Testing Library, Playwright

**Spec:** `docs/superpowers/specs/2026-12-13-owner-dashboard-design.md` · contract: `docs/api.md` ส่วน "Dashboard เจ้าของระบบ (2026-12-13)" · `docs/data-model.md` ส่วน "daily_visits: migration 006"

## Global Constraints

- ห้าม commit / push / สร้าง branch · ห้ามเพิ่ม dependency · ห้ามเปิดซิมจริง · ห้ามแตะ `backend/.env`, `backend/data/`, `backend/backups/`
- Node ใน WSL: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"` ก่อน npm/node
- baseline backend: `npm test` = 273 tests, 272 pass, 1 skip (Postgres ข้ามเมื่อไม่มี `MBOT2_TEST_DATABASE_URL`)
- วัน = ปฏิทินไทย UTC+7 `YYYY-MM-DD` · เวลา = ISO 8601 UTC · ชื่อฟิลด์ `snake_case`
- ค่าคงที่: `BACKUP_MAX_AGE_HOURS = 26` · `DISK_WARN_FREE_RATIO = 0.15` · `DISK_BAD_FREE_RATIO = 0.05` · `FAILED_LOGIN_ALERT = { window_hours: 24, threshold: 20 }` · role_changes 5 แถว · recent 8 แถว · CSV ไม่เกิน 3660 แถวรายวัน
- `range ∈ 7d, 30d, all` อื่น → 400 `VALIDATION` `ช่วงเวลาต้องเป็น 7d, 30d หรือ all`
- migration Postgres ใหม่ `006_daily_visits.sql` เท่านั้น ห้ามแก้ 001–005 · SQL ตรงตาม data-model.md
- ข้อความไทยทุกข้อความตรงตาม spec ข้อ 4.1, 4.3, 4.5, 5.3, 8
- frontend: ใช้ component ใน `src/ui` + tokens เท่านั้น · ห้ามเพิ่ม lint warning และแก้ warning ในไฟล์ที่แตะ
- ห้ามคำนวณหรือส่งฟิลด์ที่ contract ไม่มี

## Review Focus

1. **ฐานข้อมูลว่าง/ติดตั้งใหม่** (ไม่มี missions, audit, daily_visits, backup): dashboard ต้องตอบ 200 ตัวเลขเป็น 0 ไม่ใช่ null (`COALESCE`) และหน้าเว็บไม่พัง → เทสใน Task 3 ขั้น 1 และ Task 6 ขั้น 1
2. **เที่ยงคืนเวลาไทย** (17:00Z): การนับสมาชิกต่อวันและการแบ่งวันในกราฟ/CSV ต้องเปลี่ยนวันตรง 17:00:00.000Z → เทสใน Task 2 ขั้น 1
3. **request พร้อมกันครั้งแรกของวัน**: ต้องนับสมาชิกครั้งเดียว → เทส `Promise.all` สองคำขอใน Task 2 ขั้น 1
4. **ชื่อผู้ใช้ที่ขึ้นต้นด้วย `=`/`-`/`@`** ใน audit CSV และค่าตัวเลขติดลบต้องไม่ถูกเติม `'` → เทสใน Task 4 ขั้น 1
5. **result ที่ไม่รู้จัก/null และ `ros` ไม่เชื่อม**: หน้าไม่พัง (บั๊ก ก, ค) → เทสใน Task 5 ขั้น 1 และ Task 6 ขั้น 1

## ลำดับและการทำขนาน

```
Task 1 (health) ─┐
                 ├─► Task 3 (dashboard JSON) ─► Task 4 (CSV) ─┐
Task 2 (visits) ─┘                                            ├─► Task 7 (QA)
Task 5 (format) ─► Task 6 (Dashboard UI) ─────────────────────┘
```
- Task 1 และ 2 ไม่แตะไฟล์เดียวกัน ทำขนานได้ (ถ้ามี backend-builder ตัวเดียวให้ทำ 1 → 2)
- Task 5–6 (ui-builder) เริ่มได้ทันที ยึด contract ใน api.md (mock `api`)
- plan guest (`2026-12-13-guest-trial-tour.md`) ฝั่ง backend เริ่มได้หลัง Task 2 เสร็จ (ใช้ `bumpDailyVisit`, migration 006 ต้องมีก่อน 007)

---

### Task 1: [backend-builder] สุขภาพระบบที่เดียว (`system/health.js`)

**Files:**
- Create: `backend/src/system/health.js`, `backend/test/health.test.js`
- Modify: `backend/src/system/routes.js`

**Interfaces:**
- Produces:
  - `systemSnapshot({ db, store, runner, backupDir }) → Promise<{ server: { ok, uptime_s, node, pid }, database: { ok, size_bytes }, disk: { free_bytes, total_bytes } | null, ros: object, sim: object, backup: object | null }>` (โค้ดเดิมจาก `/admin/system` · คิวรีฐานข้อมูลที่ throw → `database = { ok: false, size_bytes: null }`)
  - `healthItems(snapshot, { now = Date.now(), dbKind = 'sqlite' } = {}) → Array<{ key, label, status: 'ok'|'warn'|'bad', text }>` ยาว 6 เรียง `server, database, backup, disk, ros, sim`
  - `export const BACKUP_MAX_AGE_HOURS = 26, DISK_WARN_FREE_RATIO = 0.15, DISK_BAD_FREE_RATIO = 0.05`
  - `/admin/system` response = ฟิลด์เดิมทั้งหมด + `health`

- [ ] **Step 1: เขียนเทสที่ล้ม** `test/health.test.js` (unit, สร้าง snapshot ด้วยมือ)
```js
const base = { server: { ok: true, uptime_s: 259200, node: 'v22.12.0', pid: 1 }, database: { ok: true, size_bytes: 12 * 1024 ** 2 },
  disk: { free_bytes: 40, total_bytes: 250 }, ros: { ros_node_running: true, team_state_fresh: true, ros_error: null },
  sim: { state: 'idle', world: null, error: null }, backup: { at: iso(NOW - 5 * H), ok: true, kind: 'auto' } };
test('health lists six items in fixed order', () => assert.deepEqual(healthItems(base, { now: NOW }).map((i) => i.key), ['server','database','backup','disk','ros','sim']));
test('backup age 25h ok, 26h warn, missing warn, failed bad', ...)   // status ok / warn / warn / bad, text 'ยังไม่เคยสำรองข้อมูล', 'รอบล่าสุดล้มเหลว'
test('disk 16% ok, 15% warn, 5% bad, null warn', ...)               // text null → 'อ่านพื้นที่ดิสก์ไม่ได้'
test('ros down is bad', ...)                                        // text 'ยังไม่เชื่อม' or 'ยังไม่เชื่อม: <ros_error>'
test('sim error is warn with code', ...)                            // text 'ล้มล่าสุด: BUILD_FAILED'
test('database text names the engine', ...)                         // dbKind 'postgres' → 'Postgres · 12 MB'; ok false → bad 'ตรวจฐานข้อมูลไม่ผ่าน'
test('GET /admin/system keeps old fields and adds health', ...)     // startTestApp + loggedIn admin: keys server,database,disk,ros,sim,backup,missions_24h,messages_new,health; health.length === 6
```
- [ ] **Step 2: รัน** `cd backend && node --test test/health.test.js` → FAIL (`health.js` ไม่มี)
- [ ] **Step 3: เขียน `system/health.js`** ย้าย `startedAt`, `diskInfo`, คิวรี database/backup ออกจาก `routes.js` · ข้อความตามตาราง spec ข้อ 4.1 (ใช้ฟังก์ชัน bytes/duration ภายในไฟล์ ปัดแบบหน้าเดิม: `KB/MB/GB`, `นาที/ชม./วัน`) · `routes.js` เรียก `systemSnapshot` แล้วเติม `missions_24h`, `messages_new`, `health: healthItems(snapshot, { dbKind: db.kind })`
- [ ] **Step 4: รัน** `node --test test/health.test.js test/admin.test.js test/phase2.test.js` → PASS

---

### Task 2: [backend-builder] ตาราง `daily_visits` + นับสมาชิกรายวัน

**Files:**
- Create: `backend/src/db/visits.js`, `backend/migrations/postgres/006_daily_visits.sql`, `backend/test/visits.test.js`
- Modify: `backend/src/db/schema.sql`, `backend/src/db/postgres.js` (`assertSchemaCurrent`), `backend/src/system/backups.js`, `backend/src/auth/sessions.js`, `backend/test/postgres.test.js`, `backend/test/backup-migrations.test.js`

**Interfaces:**
- Produces (`db/visits.js`):
  - `export const VISIT_FIELDS = ['members', 'trials', 'trial_signups']`
  - `thaiDay(input = Date.now()) → 'YYYY-MM-DD'` (รับ ms, Date หรือ ISO string)
  - `thaiDayStartIso(day) → string` = `new Date(day + 'T00:00:00+07:00').toISOString()`
  - `addDays(day, n) → 'YYYY-MM-DD'`
  - `bumpDailyVisit(db, field, day = thaiDay()) → Promise<void>` · field นอก `VISIT_FIELDS` → `throw new Error('Unknown visit field')`
  - `dailyVisitsSince(db, fromDay) → Promise<Array<{ day, members, trials, trial_signups }>>` เรียงตาม day
  - `trackingSince(db) → Promise<string | null>`
- Consumes: `userForToken` เดิมใน `auth/sessions.js`

- [ ] **Step 1: เขียนเทสที่ล้ม** `test/visits.test.js`
```js
test('thaiDay switches at 17:00Z', () => {
  assert.equal(thaiDay('2026-12-12T16:59:59.999Z'), '2026-12-12');
  assert.equal(thaiDay('2026-12-12T17:00:00.000Z'), '2026-12-13');
  assert.equal(thaiDayStartIso('2026-12-13'), '2026-12-12T17:00:00.000Z');
  assert.equal(addDays('2026-12-01', -1), '2026-11-30');
});
test('bumpDailyVisit upserts one row per day', ...)        // 2 × members + 1 × trials → { members: 2, trials: 1, trial_signups: 0 }
test('bumpDailyVisit rejects unknown field', ...)          // 'members; DROP TABLE users' → rejects /Unknown visit field/
test('a member is counted once per Thai day', ...)         // makeUser; createSession; userForToken ×2 → members 1
test('concurrent first requests count once', ...)          // await Promise.all([userForToken(t), userForToken(t)]) → members 1
test('a member seen yesterday counts again today', ...)   // UPDATE users SET last_seen_at = (thaiDayStartIso(today) − 1 ms) → userForToken → แถววันนี้ members === 1
test('two members count separately', ...)                  // members 2
test('trackingSince is null on an empty table', ...)
```
- [ ] **Step 2: รัน** `node --test test/visits.test.js` → FAIL
- [ ] **Step 3: เขียน `db/visits.js`** · SQL upsert ตาม data-model.md (ใช้ได้ทั้งสองฐาน)
- [ ] **Step 4: schema + migration** · `schema.sql` เพิ่มตารางและ index `audit_action_at` · สร้าง `006_daily_visits.sql` ตาม data-model.md ทุกบรรทัด · `assertSchemaCurrent` รายการที่ 3 ข้อความตาม data-model.md
- [ ] **Step 5: แก้ `userForToken`** ตาม spec ข้อ 6.2 (UPDATE แบบมีเงื่อนไข → `changes === 1` → `bumpDailyVisit(db, 'members', day)` · ไม่อย่างนั้น UPDATE เดิม)
- [ ] **Step 6: backups** · `RESTORE_TABLES` + `'daily_visits'` · `NEW_MISSION_TABLES` → `OPTIONAL_TABLES` + `'daily_visits'` · เทสใน `backup-migrations.test.js`: snapshot ที่ไม่มีคีย์ `daily_visits` กู้คืนได้และตารางว่าง
- [ ] **Step 7: Postgres test** · `postgres.test.js`: assert ไฟล์สุดท้ายเป็น `006_daily_visits.sql` (plan guest จะเปลี่ยนเป็น 007) · รัน 001–005 แบบเดิม · `assertSchemaCurrent` reject `/migration 006/` · รัน 006 สองครั้ง · `bumpDailyVisit(db, 'members')` สองครั้ง → 2
- [ ] **Step 8: รัน** `node --test test/visits.test.js test/backup-migrations.test.js test/db.test.js test/auth.test.js` → PASS

---

### Task 3: [backend-builder] `GET /admin/dashboard` ตาม contract ใหม่

**Files:**
- Modify: `backend/src/admin/dashboard.js` (เขียนใหม่), `backend/src/admin/routes.js`, `backend/src/app.js`, `backend/test/admin.test.js` (เทส dashboard เดิม), `backend/test/phase2.test.js` (ถ้าอ้างฟิลด์ที่ถูกตัด)
- Create: `backend/test/dashboard.test.js`

**Interfaces:**
- Consumes: `systemSnapshot`, `healthItems` (Task 1) · `thaiDay`, `thaiDayStartIso`, `addDays`, `dailyVisitsSince`, `trackingSince` (Task 2) · `getSettings` · `roleKey` จาก `auth/permissions.js`
- Produces:
  - `isRange(value) → boolean` (เดิม)
  - `export const FAILED_LOGIN_ALERT = { window_hours: 24, threshold: 20 }`
  - `export const IMPORTANT_ACTIONS = { 'user.register': 'สมัครสมาชิก', … }` ครบ 15 รายการตาม spec ข้อ 4.5
  - `resolvePeriod(db, range, now) → Promise<{ from, to, previous_from, previous_to }>` (all → `from` จาก `MIN(users.created_at)`)
  - `dashboard(db, { range, store, runner, backupDir, now = Date.now() }) → Promise<DashboardResponse>` (shape = api.md)
  - `createAdminRouter({ db, runner, store, backupDir })` · `app.js` ส่ง `store`, `backupDir`

- [ ] **Step 1: เขียนเทสที่ล้ม** `test/dashboard.test.js` (startTestApp + `loggedIn` แอดมิน + fake runner ที่ `state()` คืนค่าที่ตั้งได้)
```js
test('empty install answers zeros, six health items, no removed fields', ...)
  // keys: range, period, health, todo, kpi, tracking_since, per_day, funnel, security, recent
  // for (k of ['sim','lessons','worlds','lesson_completion','members_total','online','results','failed_logins']) assert.ok(!(k in d))
  // d.kpi.missions.current deepEqual { count: 0, ok: 0 }; d.tracking_since === null; d.per_day.length === 7
test('range=all has null previous everywhere and 30 chart days', ...)
  // period.previous_from === null; every kpi.*.previous === null; security.failed_logins.previous === null; per_day.length === 30
test('range=30d has 30 chart days; range=1y is 400', ...)
test('suspended todo counts suspended only (bug ข)', ...)
  // 1 suspended + 1 banned → todo.find(kind==='suspended') deepEqual { kind:'suspended', severity:'warn', count:1, text:'1 บัญชีถูกระงับอยู่', link:'/admin/users?status=suspended' }
test('failed login alert at 20 in 24h', ...)
  // writeAudit auth.failed ×19 → no failed_logins todo; ×1 more → count 20, severity 'bad'; one row at now-25h is not counted in last_24h
test('backup, disk and sim todos follow health', ...)
  // no backups → todo kind 'backup' text 'ยังไม่เคยสำรองข้อมูล' link '/admin/backups'; runner error {code:'BUILD_FAILED'} → 'ซิมล้มล่าสุด: BUILD_FAILED'
test('kpi compares with the previous period', ...)
  // insert missions started at now-1d (ok) and now-8d (stop) → current {count:1, ok:1}, previous {count:1, ok:0}
  // bumpDailyVisit(db,'members', addDays(today,-8)) → kpi.visitors.previous.members === 1
test('recent shows Thai labels and hides raw actions', ...)
  // write user.suspend then auth.failed then sim.start → recent[0].label === 'ระงับบัญชี'; !('action' in recent[0]); no row with summary of auth.failed
test('role changes show from/to roles', ...)
  // owner POST /admin/users/:id/role {role:'admin'} → security.role_changes[0] matches { from_role:'member', to_role:'admin', target_name:<name> }
```
- [ ] **Step 2: รัน** `node --test test/dashboard.test.js` → FAIL
- [ ] **Step 3: เขียน `dashboard.js` ใหม่** · คิวรีตาม spec ข้อ 4.4 รันใน `Promise.all` · `SUM(CASE …)` ห่อ `COALESCE(…, 0)` · `per_day` เติม 0 ให้ครบวัน · todo ตามตารางข้อ 4.3 (ลำดับตายตัว) · `role_changes` แปลง before/after ด้วย `roleKey` (JSON พัง → null) · ลบ `dayKey` เดิม
- [ ] **Step 4: router + app** · route `/dashboard` ส่ง `{ range, store, runner, backupDir }` · แก้ assert เดิมใน `admin.test.js` ให้ตรง contract ใหม่ (ไม่มี `online`, `lesson_completion`, `kpi.users`)
- [ ] **Step 5: รัน** `node --test test/dashboard.test.js test/admin.test.js test/phase2.test.js` → PASS

---

### Task 4: [backend-builder] ส่งออก CSV + กัน CSV injection

**Files:**
- Create: `backend/src/csv.js`, `backend/test/csv.test.js`
- Modify: `backend/src/admin/dashboard.js` (`dashboardCsv`), `backend/src/admin/routes.js`, `backend/src/db/audit.js`, `backend/test/dashboard.test.js`

**Interfaces:**
- Produces:
  - `csvCell(value) → string` · `csvLine(cells) → string` (ต่อด้วย `,`)
  - `dashboardCsv(db, { range, now = Date.now() }) → Promise<{ filename: string, body: string }>` · `body` ไม่มี BOM (route เติม)
  - route `GET /admin/dashboard/export.csv` perm `dash.view` ตั้ง header ตาม api.md แล้ว `res.send('﻿' + body)`
- Consumes: `resolvePeriod`, `dailyVisitsSince`, `thaiDay` และคิวรี KPI เดียวกับ Task 3 (แยกเป็นฟังก์ชันภายใน `kpiFor(db, period)` ใช้ร่วมกัน ห้ามเขียนคิวรีซ้ำ)

- [ ] **Step 1: เขียนเทสที่ล้ม**
```js
// test/csv.test.js
for (const [input, out] of [['=1+1', "'=1+1"], ['+1', "'+1"], ['-1', "'-1"], ['@a', "'@a"], ['\tx', "'\tx"],
  ['a,b', '"a,b"'], ['a"b', '"a""b"'], [42, '42'], [-5, '-5'], [null, ''], ['=HYPERLINK("x")', '"\'=HYPERLINK(""x"")"']])
  test(`csvCell ${JSON.stringify(input)}`, () => assert.equal(csvCell(input), out));
// test/dashboard.test.js
test('dashboard CSV has BOM, CRLF, headers and seven daily rows', ...)
  // status 200; content-type /text\/csv; charset=utf-8/; content-disposition /attachment; filename="dashboard-7d-\d{4}-\d{2}-\d{2}\.csv"/
  // body.charCodeAt(0) === 0xFEFF; lines = body.slice(1).split('\r\n')
  // lines[3] === 'ตัวชี้วัด,ช่วงนี้,ช่วงก่อน'; lines[11] === ''; lines[12] starts 'วันที่,สมาชิกที่เข้าใช้'; lines 13–19 = 7 days
  // body ends with '\r\n' after the last row → lines.length === 21 and lines[20] === ''
test('dashboard CSV for all has no previous column values', ...)   // lines[1] === 'เทียบกับ,ไม่มี'; KPI rows end with ','
test('dashboard CSV needs dash.view', ...)                         // member 403 FORBIDDEN; anonymous 401
test('audit CSV escapes formula names', ...)                       // user display_name '=HYPERLINK("x")' + audit row → body contains "'=HYPERLINK"
```
(หมายเหตุ: test client ใน `helpers.js` คืน body เป็น text ได้เมื่อ JSON.parse ล้ม · ถ้าตัด BOM ก่อนตรวจให้อ่านจาก `response.body`)
- [ ] **Step 2: รัน** `node --test test/csv.test.js test/dashboard.test.js` → FAIL
- [ ] **Step 3: เขียน `csv.js`, `dashboardCsv`, route** · `auditCsv` ใช้ `csvCell` ใหม่ (ลบตัวเดิมใน `audit.js`)
- [ ] **Step 4: รัน** `node --test test/csv.test.js test/dashboard.test.js test/admin.test.js` → PASS
- [ ] **Step 5: รันชุดเต็ม** `cd backend && npm test` → pass ทั้งหมด (จำนวนเทส > 273, fail 0)

---

### Task 5: [ui-builder] `resultInfo` + `fmtDelta` (บั๊ก ค)

**Files:**
- Modify: `frontend/src/lib/format.js`, `frontend/src/lib/format.test.js`, `frontend/src/pages/console/Control.jsx`, `frontend/src/pages/console/MissionDetail.jsx`, `frontend/src/features/missions/HistoryList.jsx`

**Interfaces:**
- Produces:
  - `resultInfo(key) → { label, tone, color }` · ไม่รู้จัก → `{ label: key ?? 'ไม่ทราบ', tone: 'gray', color: 'var(--ink-3)' }`
  - `fmtDelta(current, previous) → string | null` ตามกฎ spec ข้อ 8

- [ ] **Step 1: เขียนเทสที่ล้ม** ใน `format.test.js`
```js
expect(resultInfo('ok').label).toBe('ครบ');
expect(resultInfo('weird')).toEqual({ label: 'weird', tone: 'gray', color: 'var(--ink-3)' });
expect(resultInfo(null).label).toBe('ไม่ทราบ');
expect(fmtDelta(5, null)).toBeNull();
expect(fmtDelta(0, 0)).toBe('เท่าเดิม');
expect(fmtDelta(3, 0)).toBe('ใหม่ (ช่วงก่อนไม่มี)');
expect(fmtDelta(120, 100)).toBe('▲ 20% จากช่วงก่อน');
expect(fmtDelta(85, 100)).toBe('▼ 15% จากช่วงก่อน');
expect(fmtDelta(100, 100)).toBe('เท่าเดิม');
```
- [ ] **Step 2: รัน** `cd frontend && npx vitest run src/lib/format.test.js` → FAIL
- [ ] **Step 3: เขียนฟังก์ชัน** และแทน `RESULT[x]` ทุกที่ด้วย `resultInfo(x)` (Dashboard ทำใน Task 6)
- [ ] **Step 4: รัน** `npx vitest run src/lib/format.test.js` → PASS · `grep -rn "RESULT\[" src --include=*.jsx | grep -v test` เหลือแค่ `Dashboard.jsx` (หมดหลัง Task 6)

---

### Task 6: [ui-builder] หน้า Dashboard ใหม่ + SystemStatus อ่าน `health`

**Files:**
- Create: `frontend/src/features/admin/HealthStrip.jsx`, `frontend/src/features/admin/VisitsChart.jsx`, `frontend/src/pages/admin/Dashboard.test.jsx`
- Modify: `frontend/src/pages/admin/Dashboard.jsx` (เขียนใหม่), `frontend/src/pages/admin/SystemPages.jsx` (`SystemStatus`), `frontend/src/styles/components.css`

**Interfaces:**
- Consumes: contract api.md "Dashboard เจ้าของระบบ" · `resultInfo`, `fmtDelta`, `fmtRelative` · `ROLE_LABEL` จาก `lib/auth.jsx` · `Stat`, `Segmented`, `Notice`, `ErrorNotice`, `Skeleton`, `Pill`, `Icon`, `Button`
- Produces:
  - `HealthStrip({ items })` → `<Link to="/admin/system">` เดียว · ต่อรายการ: จุดสี (`ok` → `var(--go)`, `warn` → `var(--warn)`, `bad` → `var(--red-ink)`) + `label` + คำสถานะ `ปกติ`/`ควรตรวจ`/`มีปัญหา` · `title={text}`
  - `VisitsChart({ days, trackingSince })` แท่งซ้อน members (`var(--blue)`) / trials (`var(--orange)`) · `role="img"` + `aria-label` สรุป
  - `SystemStatus` แสดง `StatusCard` จาก `d.health` (ลบ `backupAge`, `diskPct` และเกณฑ์ในหน้า) · การ์ด 24 ชม. เดิมคงไว้

- [ ] **Step 1: เขียนเทสที่ล้ม** `Dashboard.test.jsx` (mock `../../lib/api.js`, ห่อ `MemoryRouter`)
```jsx
it('renders the contract example', ...)              // health labels 6 ตัว, 'ต้องจัดการ', 'คนเข้า', 'สมาชิก 120 · guest 45', '▲ 20% จากช่วงก่อน'
it('does not crash when ROS is down and sim idle (bug ก)', ...)   // health ros status 'bad' → text 'มีปัญหา' อยู่ในจอ
it('shows no-backlog notice when todo is empty', ...)            // 'ไม่มีเรื่องค้าง'
it('hides comparisons for range=all', ...)            // previous null ทุกตัว → ไม่มี 'จากช่วงก่อน' ใน DOM
it('shows empty chart text when tracking_since is null', ...)   // 'ยังไม่มีข้อมูลคนเข้า เริ่มนับหลังอัปเดตนี้'
it('never prints raw audit actions', ...)            // queryByText(/user\.suspend|role\.change/) === null
it('export link follows the selected range', ...)    // คลิก '30 วัน' → link 'ส่งออก CSV' href '/api/v1/admin/dashboard/export.csv?range=30d'
it('shows mission success as dash when count is 0', ...)        // 'สำเร็จ –'
```
และเทส `SystemStatus` 1 ตัว: health 6 รายการ → การ์ดแสดง `text` และป้าย `ควรตรวจ` สำหรับ warn
- [ ] **Step 2: รัน** `npx vitest run src/pages/admin/Dashboard.test.jsx` → FAIL
- [ ] **Step 3: เขียนหน้า** ตามลำดับเนื้อหา spec ข้อ 1 และข้อความ spec ข้อ 8 · ลบ `Chart`, `SIM_TEXT`, ส่วนบทเรียน/สนาม/online เดิม · CSS ใหม่ใช้ `var(--…)` เท่านั้น · แถบสุขภาพ 6 คอลัมน์ → 3×2 ที่ ≤ 640px
- [ ] **Step 4: รัน** `npx vitest run src/pages/admin/Dashboard.test.jsx src/lib/format.test.js` → PASS
- [ ] **Step 5: รันชุดเต็ม** `npm run check` → lint (warning ไม่เพิ่ม) + vitest + build ผ่าน · `npm run test:e2e` ผ่าน (desktop + 360px)

---

### Task 7: [qa-reviewer] ตรวจรอบเดียว (`model: opus` เพราะมี migration)

**Files:** อ่าน diff ทั้งหมดของ Task 1–6 · เขียนได้เฉพาะไฟล์เทส

- [ ] ตรวจเกณฑ์ spec ข้อ 10 ครบทุกข้อ (backend 1–14, frontend 1–4)
- [ ] `006_daily_visits.sql` ตรงกับ data-model.md ตัวต่อตัว · ไม่แก้ 001–005
- [ ] `bumpDailyVisit` whitelist ชื่อคอลัมน์ · ไม่มี string interpolation จาก input อื่น
- [ ] `recent` ไม่มี `auth.failed` · response ไม่มีฟิลด์ที่ถูกตัด · ไม่มีฟิลด์นอก contract
- [ ] เปิด CSV ตัวอย่างด้วยการดู bytes: BOM `EF BB BF`, `\r\n`, ชื่อที่ขึ้นต้น `=` ถูกเติม `'`
- [ ] รัน `cd backend && npm test` และ `cd frontend && npm run check && npm run test:e2e` แนบตัวเลข
- [ ] รายงาน PASS/FAIL ≤ 40 บรรทัด
