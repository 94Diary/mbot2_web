# Dashboard รอบ 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dashboard มองง่ายด้วยภาษาคนทั่วไป: ลำดับการใช้ซิมนับเป็นคน + หน้ารายคน `/admin/sim-usage`, กราฟคนเข้าเจาะลง วัน/เดือน/ปี, การ์ดกิจกรรมสำคัญแบบแท็บที่ยุบล็อกอินล้มเหลวและไม่โชว์ IP, หน้า Audit กรองกลุ่มได้และแสดงชื่อไทย

**Architecture:**
- backend: ค่าคงที่ชื่อไทย/กลุ่ม/การยุบอยู่ที่ `admin/actions.js` (ฟังก์ชันบริสุทธิ์) · `admin/visits.js` รวมรายวันเป็นเดือน/ปีใน JS · `admin/simUsage.js` รวมรายคนใน JS · `admin/dashboard.js` เปลี่ยน shape · `db/audit.js` รับ `actions` array · ไม่มี migration
- frontend: features ใหม่ 3 ตัว (`VisitsPanel`, `SimUsageSteps`, `ActivityCard`) + `VisitsChart` เขียนใหม่ · หน้าใหม่ `SimUsage` · `Audit` อ่าน URL และแสดง `label`

**Tech Stack:** Express 5, node:test, node:sqlite, pg · React 19, Vitest + Testing Library, Playwright

**Spec:** `docs/superpowers/specs/2026-12-13-dashboard-round2-design.md` · contract: `docs/api.md` ส่วน "Dashboard รอบ 2 (2026-12-13)" · ของรอบ 1 (อ่านประกอบ ห้ามแก้): `docs/superpowers/specs/2026-12-13-owner-dashboard-design.md`

## Global Constraints

- ห้าม commit / push / สร้าง branch · ห้ามเพิ่ม dependency · ห้ามเปิดซิมจริง · ห้ามแตะ `backend/.env`, `backend/data/`, `backend/backups/`
- Node ใน WSL: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"` ก่อน npm/node
- baseline backend (2026-12-13 ก่อนเริ่มรอบ 2): `npm test` = 443 tests, 442 pass, 1 skip
- **ไม่มี migration ไม่แก้ `schema.sql` ไม่แก้ `backend/migrations/`** ถ้าคิดว่าต้องมี index ใหม่ ให้หยุดและรายงาน
- **ข้อความไทยทุกจุดตรงตาม spec ข้อ 4 และ 6 ทุกตัวอักษร** ห้ามแต่งเอง · ห้ามแสดงรหัสภาษาอังกฤษดิบ (`auth.failed`, `sim.start`, ...) บนหน้าจอ
- `/admin/dashboard` ห้ามมี IP ในทุกรูปแบบ (ดิบหรือ hash) · บัญชีใน summary แถวล็อกอินล้มเหลวต้องผ่าน `maskAccount`
- `IN (...)` สร้างจากค่าคงที่ใน `actions.js` + placeholder `?` เท่านั้น
- วัน = ปฏิทินไทย UTC+7 ผ่าน `thaiDay`, `addDays`, `thaiDayStartIso` ของ `db/visits.js` · ไม่ใช้ฟังก์ชันวันที่ของ SQL
- Postgres คืน `COUNT`/`SUM` เป็น string → ผ่าน `num()` ทุกค่า
- frontend: `src/ui` + tokens เท่านั้น · ไม่มี tooltip ลอย (ใช้บรรทัดรายละเอียด) · ห้ามเพิ่ม lint warning และแก้ warning ในไฟล์ที่แตะ
- ห้ามส่งฟิลด์ที่ contract ไม่มี

## Review Focus

1. **การยุบแถวล็อกอินล้มเหลว**: ยุบเฉพาะแถวติดกัน · บัญชีเดียวกัน **หรือ** IP เดียวกันกับแถวแรกของกลุ่ม · ไม่ยุบข้ามแถวอื่น · IP ไม่หลุดออกใน response → Task 1, Task 3
2. **ขอบหน้าต่างกราฟ**: เดือน 28/29/30/31 วัน, ข้ามปี (ม.ค. ◀ → ธ.ค. ปีก่อน), เที่ยงคืนไทย 17:00Z, `tracking_since` อยู่กลางเดือน, เดือนปัจจุบันที่ยังไม่จบ (`future`, `counted_days`) → Task 2
3. **ตัวเลขต้องตรงกันข้ามการ์ด**: `sim_usage.save.count === kpi.missions.current.count`, `goal.count === kpi.missions.current.ok`, `activity.<tab>.total` = จำนวนที่หน้า Audit ได้จากลิงก์เดียวกัน → Task 3, Task 4
4. **สิทธิ์**: sim-usage ต้อง `data.view` · visits ต้อง `dash.view` · guest 403 `TRIAL_NOT_ALLOWED` → Task 2, Task 4
5. **คีย์บอร์ดและทัชในกราฟ**: roving tabindex, Enter เจาะลง, แตะครั้งแรกแสดงค่า แตะซ้ำเจาะลง, 360px ไม่ล้น → Task 6, Task 9

## ลำดับและการทำขนาน

```
backend-builder:  Task 1 (actions.js) ─► Task 3 (dashboard + audit group) ─┐
                  Task 2 (visits)  ── ขนานกับ Task 1 ได้ ─────────────────┤
                  Task 4 (sim-usage) ── หลัง Task 3 (ใช้ simUsage) ────────┤
                                                                            ├─► Task 9 (qa-reviewer)
ui-builder:       Task 5 (format + labels) ─► Task 6 (กราฟ) ─┐              │
                                            Task 7 (การ์ด+Dashboard) ─► Task 8 (SimUsage + Audit + e2e) ─┘
```
- **backend กับ ui ทำขนานกันได้ทั้งหมด** เพราะยึด `docs/api.md` เดียวกัน (ui ใช้ mock ใน Vitest/Playwright)
- ใน backend: Task 1 ∥ Task 2 · Task 3 หลัง Task 1 · Task 4 หลัง Task 3 (ไฟล์ `admin/routes.js` แก้ทีละ task)
- ใน ui: Task 6 ∥ Task 7 หลัง Task 5 · Task 8 หลัง Task 7 (ไฟล์ `main.jsx`, e2e mock ชุดเดียว)
- QA: **ใช้ sonnet ได้** (ไม่แตะ auth, migration, ความลับ หรือ ROS)

---

### Task 1: [backend-builder] ชื่อไทย กลุ่ม และการยุบ (`admin/actions.js`)

**Files:**
- Create: `backend/src/admin/actions.js`
- Create: `backend/test/actions.test.js`

- [ ] **ขั้น 1: เขียนเทสก่อน** (`node --test test/actions.test.js` ต้อง FAIL)
  - `labelOf('auth.failed') === 'เข้าสู่ระบบไม่สำเร็จ'` · `labelOf('x.y') === 'อื่น ๆ'` · `groupOf('role.change') === 'security'` · `groupOf('user.profile') === null`
  - `actionsOf('important')` ยาว 17 และเท่ากับรวม 3 กลุ่ม · `actionsOf('nope')` → null
  - `failedAccount('เข้าสู่ระบบไม่สำเร็จ (a@b.co)') === 'a@b.co'` · ไม่มีวงเล็บ → null
  - `maskAccount('somchai@gmail.com') === 'so•••@gmail.com'` · `maskAccount('ab') === 'ab•••'` · `maskAccount(null) === null` · `maskAccount('a@x.io') === 'a•••@x.io'`
  - `collapseFailed(rows)` (rows ใหม่ → เก่า มี `id, at, action, summary, ip, actor_name`):
    - 5 แถว `auth.failed` บัญชีเดียวกัน → 1 แถว `count 5`, `id/at` = ใหม่สุด, `first_at` = เก่าสุด, summary `เข้าสู่ระบบไม่สำเร็จ 5 ครั้ง · บัญชี so•••@gmail.com`
    - 2 บัญชี IP เดียวกัน → `เข้าสู่ระบบไม่สำเร็จ 2 ครั้ง · 2 บัญชีจากที่เดียวกัน`
    - มี `role.change` คั่น → 2 กลุ่ม
    - แถวเดียว → `เข้าสู่ระบบไม่สำเร็จ · บัญชี so•••@gmail.com`, `count 1`
    - ทุกแถวผลลัพธ์ไม่มี key `ip` และ `action`
  - **ครอบคลุมทุก action**: อ่านทุกไฟล์ `.js` ใน `backend/src` และ `backend/scripts` ด้วย regex `action: '([a-z_.]+)'` + เพิ่ม `user.suspend`, `user.ban`, `lesson.publish`, `lesson.update` → ทุกตัวมีใน `ACTION_LABELS`
- [ ] **ขั้น 2: เขียน `actions.js`** ตาราง spec ข้อ 5.3 · export `ACTION_LABELS, ACTION_GROUPS, GROUP_KEYS, actionsOf, labelOf, groupOf, failedAccount, maskAccount, collapseFailed`
- [ ] **ขั้น 3:** `node --test test/actions.test.js` PASS

### Task 2: [backend-builder] กราฟคนเข้าเจาะลง (`admin/visits.js`)

**Files:**
- Create: `backend/src/admin/visits.js`
- Modify: `backend/src/admin/routes.js` (2 route ใหม่ ใต้ `requirePerm('dash.view')`)
- Create: `backend/test/visits-view.test.js`

- [ ] **ขั้น 1: เทส** (ใช้ `now` คงที่ เช่น `Date.parse('2026-12-13T05:00:00Z')` และ seed `daily_visits` ตรง ๆ)
  - ไม่ส่งอะไร → `unit 'day'`, `at '2026-12'`, 31 ช่อง, `next_at null`, `up {unit:'month', at:'2026'}`
  - `2026-12-05` `weekend true` (เสาร์) · `2026-12-06` true (อาทิตย์) · `2026-12-07` false
  - `tracking_since = '2026-12-05'` → ช่อง 1–4 `before_tracking true` · ช่อง 14–31 `future true` · `counted_days 9` · `avg_per_day` = total/9 ปัด 2 ตำแหน่ง
  - `unit=month&at=2026` → 12 ช่อง key `2026-01…2026-12` ผลรวมถูก · `up {unit:'year', at:null}` · `weekend` false ทั้งหมด
  - `unit=year` → ช่องจากปีของ tracking_since ถึงปีนี้ · `prev_at/next_at/up/summary.previous` null
  - `unit=day&at=2026-01` → `prev_at '2025-12'` ถ้า tracking_since ≤ 2025-12-31 ไม่งั้น null · ก.พ. 2028 มี 29 ช่อง
  - `summary.max` เท่ากันเอาช่องแรก · total 0 → `max null`
  - `summary.previous` ใช้ `counted_days` ของหน้าต่างก่อน
  - 400: `unit=week`, `unit=day&at=2026`, `unit=month&at=2026-12`, `at=2019-05`, `at=2027-01` (อนาคต)
  - CSV: BOM · `\r\n` ทุกบรรทัด · บรรทัด 1–4 ตาม spec 4.3 · month มีบรรทัดหมายเหตุ · ข้ามช่อง future · ช่อง before_tracking เป็นค่าว่าง · filename `visits-day-2026-12.csv`, `visits-year-all.csv`
  - สิทธิ์: member 403 `FORBIDDEN` · guest 403 `TRIAL_NOT_ALLOWED` · ไม่ล็อกอิน 401
- [ ] **ขั้น 2:** `parseVisitsQuery(query, now)` → `{unit, at}` หรือ throw `badRequest('ช่วงเวลาไม่ถูกต้อง')` · `visitsView(db, {unit, at, now})` · `visitsCsv(db, {unit, at, now})` → `{filename, body}`
- [ ] **ขั้น 3: route** `GET /admin/dashboard/visits` และ `GET /admin/dashboard/visits/export.csv` (header เหมือน dashboard CSV เดิม) · ไม่เขียน audit
- [ ] **ขั้น 4:** `node --test test/visits-view.test.js` PASS

### Task 3: [backend-builder] `/admin/dashboard` shape ใหม่ + audit `group`

**Files:**
- Modify: `backend/src/admin/dashboard.js`
- Modify: `backend/src/db/audit.js`
- Modify: `backend/src/admin/routes.js` (`auditFilter` + map `label/group` ใน items)
- Modify: `backend/test/dashboard.test.js`, `backend/test/admin.test.js` (เฉพาะส่วนที่ตรวจ `funnel/per_day/security/recent`)

- [ ] **ขั้น 1: เทส** (แก้เทสเดิมที่ตรวจฟิลด์ที่ตัด ให้ตรวจว่า "ไม่มี" แทน)
  - response ไม่มี `per_day, funnel, security, recent` · มี `sim_usage, failed_logins, activity`
  - `todo` failed_logins link = `/admin/audit?action=auth.failed`
  - `sim_usage`: seed ผู้ใช้ A build 3 ครั้ง, B start 2 ครั้ง, audit `sim.start` actor null 1 แถว, ภารกิจ A 2 (ok 1), ภารกิจที่ลบ 1, ภารกิจนอกช่วง 1 → `build {people 1, count 3}`, `start {people 1, count 2}`, `save {people 1, count 2}`, `goal {people 1, count 1}` · `save.count === kpi.missions.current.count`
  - `activity`: ครบ 4 key · items ≤ 8 · seed `auth.failed` 6 แถวบัญชีเดียว ip `203.0.113.9` → แท็บ security มีแถวยุบ `count 6` · `JSON.stringify(body)` ไม่มี `203.0.113.9` · `total` = 6 + แถวอื่นในกลุ่ม · `link` ของ 7d มี `&from=` ของ all ไม่มี · แถว role.change summary `เปลี่ยนบทบาท นก: สมาชิก → ผู้ดูแล`
  - CSV dashboard: หลังแถว `ล็อกอินล้มเหลว` มีบรรทัดว่าง + `ลำดับการใช้ซิม,คน,จำนวน` + 4 แถวตาม spec 4.4 แล้วจึงเป็นส่วนรายวัน
  - `/admin/audit?group=security` คืนเฉพาะ action ในกลุ่ม · `group=x` 400 `กลุ่มไม่ถูกต้อง` · `group` + `action=auth.failed` ใช้ร่วมกัน · items มี `label`, `group` · audit CSV header ใหม่ + `\r\n`
- [ ] **ขั้น 2: `db/audit.js`** `where()` รับ `filter.actions` (array ไม่ว่าง → `a.action IN (?, …)`) · `auditCsv` header ใหม่ ใช้ `csvLine` ทุกบรรทัด จบ `\r\n` · รับ `labelOf` ผ่านพารามิเตอร์หรือ import จาก `admin/actions.js` (ไฟล์ค่าคงที่ ไม่มี DB จึง import ได้)
- [ ] **ขั้น 3: `dashboard.js`** `simUsage(db, b)` (export) · `activityFor(db, period, range)` ดึง ≤ 200 แถวของ `actionsOf('important')` + `ip` ในช่วงครั้งเดียว แบ่งตามแท็บใน JS → `collapseFailed` → slice 8 · totals ด้วย `SELECT action, COUNT(*) … GROUP BY action` แล้วรวมตามกลุ่ม · สร้าง summary role.change ใหม่ · ตัด `per_day/funnel/security/recent` · `dashboardCsv` เพิ่มส่วนลำดับการใช้ซิม
  - หมายเหตุ: ดึง 200 แถวรวมทุกกลุ่มครั้งเดียวอาจทำให้แท็บที่นาน ๆ เกิดทีได้แถวน้อย → **ดึงแยกต่อกลุ่ม 3 คิวรี (LIMIT 200)** แล้ว `all` = รวม 3 ชุดเรียง `id DESC` ก่อนยุบ
- [ ] **ขั้น 4: routes** `auditFilter` รับ `group` → ตรวจด้วย `GROUP_KEYS` → `actions: actionsOf(group)` · map items `{...a, label: labelOf(a.action), group: groupOf(a.action)}`
- [ ] **ขั้น 5:** `node --test test/dashboard.test.js test/admin.test.js` PASS

### Task 4: [backend-builder] `/admin/sim-usage` รายคน

**Files:**
- Create: `backend/src/admin/simUsage.js`
- Modify: `backend/src/admin/routes.js`
- Create: `backend/test/sim-usage.test.js`

- [ ] **ขั้น 1: เทส**
  - `steps` เท่ากับ `sim_usage.steps` ของ `/admin/dashboard` ช่วงเดียวกัน
  - แถวต่อคน `builds/starts/saves/goals/last_at` ถูก · เรียง `last_at` ใหม่ → เก่า
  - `filter=started_no_save` / `saved_no_goal` กรองถูก · `filter=x` 400 · `q=นก` ค้นชื่อ (ไม่สนตัวพิมพ์) · `q` ยาว 200 ตัวถูกตัดที่ 80 ไม่ error
  - ผู้ใช้ `status='deleted'` → `display_name null`, `avatar_color null`
  - pagination `{items,total,page,page_size}` · `page_size=15` 400 · ค่าเริ่มต้น 20
  - member 403 · guest 403 `TRIAL_NOT_ALLOWED` · ผู้ดูแล 200
- [ ] **ขั้น 2:** `simUsagePeople(db, {range, filter, q, now}, pager)` ใช้ `resolvePeriod`, `bounds` (export จาก dashboard.js ถ้ายังไม่ export), `simUsage` · 2 คิวรี GROUP BY + 1 คิวรีชื่อผู้ใช้ (`WHERE id IN (...)` แบ่งชุดละ ≤ 500) · รวม/กรอง/เรียง/slice ใน JS
- [ ] **ขั้น 3: route** `GET /admin/sim-usage` `requirePerm('data.view')` · `range` ผิด 400 ข้อความเดิมของ dashboard
- [ ] **ขั้น 4:** `node --test test/sim-usage.test.js` PASS แล้วรัน `cd backend && npm test` ชุดเต็มครั้งเดียว (คาด 443 + เทสใหม่, fail 0)

### Task 5: [ui-builder] ตัวช่วยข้อความ (`format.js`, `features/admin/labels.js`)

**Files:**
- Modify: `frontend/src/lib/format.js`, `frontend/src/lib/format.test.js`
- Create: `frontend/src/features/admin/labels.js`, `frontend/src/features/admin/labels.test.js`

- [ ] **ขั้น 1: เทส** `fmtDelta(12, 10, 'เดือนก่อน') === '▲ 20% จากเดือนก่อน'` · `fmtDelta(12, 10)` ยังได้ `… จากช่วงก่อน` · `bucketLabel('day','2026-12-06') === '6 ธ.ค. 2569'` · `bucketLabel('month','2026-12') === 'ธันวาคม 2569'` · `bucketLabel('year','2026') === 'ปี 2569'` · `windowLabel('day','2026-12') === 'ธันวาคม 2569'` · `windowLabel('month','2026') === 'ปี 2569'` · `windowLabel('year') === 'ทุกปี'` · `SIM_STEPS` 4 ตัวตามตาราง spec 6.3 · `stepPct(steps)` คืน % ของ save/goal จำกัด ≤ 100, ตัวหาร 0 → null
- [ ] **ขั้น 2:** เขียนโค้ด (วันที่ใช้ `toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok' })` ไม่ hard-code ชื่อเดือน)
- [ ] **ขั้น 3:** `npx vitest run src/lib/format.test.js src/features/admin/labels.test.js` PASS

### Task 6: [ui-builder] การ์ดคนเข้าใช้เว็บ (`VisitsPanel` + `VisitsChart`)

**Files:**
- Create: `frontend/src/features/admin/VisitsPanel.jsx`, `frontend/src/features/admin/VisitsPanel.test.jsx`
- Modify (เขียนใหม่): `frontend/src/features/admin/VisitsChart.jsx`
- Modify: `frontend/src/styles/components.css`

- [ ] **ขั้น 1: เทส** (mock `api`) ตามเกณฑ์ spec ข้อ 10 ข้อ 13: โหลดครั้งแรกเรียก `/admin/dashboard/visits` ไม่มี param · สลับ `เดือน` → `?unit=month&at=<ปีนี้>` · ◀ ▶ disabled ตาม `prev_at/next_at` · คลิกแท่งเดือน → `?unit=day&at=YYYY-MM` · focus แท่ง → บรรทัดรายละเอียด `<ชื่อช่อง> · สมาชิก m · guest t · รวม n คน` · ArrowRight ย้าย focus · Enter เจาะลง · `ขึ้นไปดูรายเดือน` ใช้ `up` · `วันนี้` ซ่อนที่มุมมองเริ่มต้น · แถบ `เริ่มนับ …` · `tracking_since null` → ข้อความว่าง · error → ErrorNotice · ลิงก์ CSV ตามมุมมอง · บรรทัดสรุปตาม spec 6.2
- [ ] **ขั้น 2:** `VisitsPanel` (state `unit/at`, `useAsync`, แถบควบคุม, สรุป, legend) · `VisitsChart` (props `{data, onDrill}` · แท่ง `<button>` roving tabindex · `pointerType` ของ `onPointerDown` แยกเมาส์/ทัช · `.vbar.wkd` opacity 0.55 · `.chart-band` ก่อนเริ่มนับ · ช่อง future เป็น div ว่าง)
- [ ] **ขั้น 3:** `npx vitest run src/features/admin/VisitsPanel.test.jsx` PASS

### Task 7: [ui-builder] การ์ดลำดับการใช้ซิม + กิจกรรมสำคัญ + Dashboard

**Files:**
- Create: `frontend/src/features/admin/SimUsageSteps.jsx`, `frontend/src/features/admin/ActivityCard.jsx`, `frontend/src/features/admin/ActivityCard.test.jsx`
- Modify: `frontend/src/pages/admin/Dashboard.jsx`, `frontend/src/pages/admin/Dashboard.test.jsx`

- [ ] **ขั้น 1: เทส** spec ข้อ 10 ข้อ 12 และ 14 · mock dashboard ใหม่ (ไม่มี `funnel/per_day/security/recent`) · ไม่มีข้อความ `auth.failed`/`sim.`/`role.` ใน DOM · หัวข้อ + คำอธิบายทุกการ์ดตรง spec · ลิงก์ KPI `ดูรายชื่อ`/`ดูภารกิจ` และ `ดูทั้งหมด` ของ sim usage ซ่อนตาม `can()` · แท็บสลับด้วยคลิกและลูกศร · `ดูทั้งหมด (1,234)` · ข้อความว่าง 4 แท็บ · แถวยุบแสดง `<first> ถึง <at>`
- [ ] **ขั้น 2:** เขียน component · Dashboard ลำดับตาม spec 6.1 · ลบ `Funnel`, การ์ดความปลอดภัย, กิจกรรมล่าสุดเดิม · แถว 2 คอลัมน์ใช้ `grid g2` (ซ้อนที่ ≤ 900px)
- [ ] **ขั้น 3:** `npx vitest run src/pages/admin/Dashboard.test.jsx src/features/admin/ActivityCard.test.jsx` PASS

### Task 8: [ui-builder] หน้า SimUsage + Audit + route + e2e

**Files:**
- Create: `frontend/src/pages/admin/SimUsage.jsx`, `frontend/src/pages/admin/SimUsage.test.jsx`
- Modify: `frontend/src/pages/admin/Audit.jsx` (+ สร้าง `Audit.test.jsx` ถ้ายังไม่มี)
- Modify: `frontend/src/main.jsx` (route `admin/sim-usage` ใต้ `<RequirePerm perm="data.view" />` ใหม่)
- Modify: `frontend/e2e/qa-owner-dashboard.spec.js` (mock shape ใหม่ + visits + sim-usage + audit)

- [ ] **ขั้น 1: เทส** spec ข้อ 10 ข้อ 15–17
- [ ] **ขั้น 2:** SimUsage ตาม spec 6.5 (`useListParams({ range: '7d', filter: '', q: '', page: 1, page_size: 20 })`) · Audit ตาม 6.6 (`useListParams` เพิ่ม `group: ''`, `from: ''`; แสดง `a.label`)
- [ ] **ขั้น 3:** `cd frontend && npm run check` ผ่าน (lint ไม่มี warning เพิ่ม) แล้ว `npm run test:e2e` ผ่านทั้ง desktop และ 360px

### Task 9: [qa-reviewer] ตรวจรอบเดียว (**sonnet**: ไม่แตะ auth, migration, ความลับ, ROS)

**อ่าน:** spec ข้อ 4–10 · `docs/api.md` ส่วน "Dashboard รอบ 2" · diff ของไฟล์ใน Task 1–8

- [ ] ตรวจเกณฑ์ spec ข้อ 10 ทีละข้อ · Review Focus 1–5 ข้างบน
- [ ] ยืนยันด้วยคำสั่ง: `grep -nw "ip" backend/src/admin/dashboard.js backend/src/admin/actions.js` (ip ใช้เทียบภายในเท่านั้น ต้องไม่อยู่ในผลลัพธ์) · `git diff --stat -- backend/migrations backend/src/db/schema.sql` (ต้องว่าง) · `grep -rnE "auth\.failed|sim\.start|role\.change" frontend/src/features/admin frontend/src/pages/admin/Dashboard.jsx frontend/src/pages/admin/SimUsage.jsx` (ห้ามเป็นข้อความแสดงผล เว้นการเทียบค่า)
- [ ] เขียนเทสเพิ่มที่จับช่องโหว่ได้ (เช่น `qa-dashboard-round2.test.js`) ถ้าพบ
- [ ] รัน `cd backend && npm test` · `cd frontend && npm run check` · `npm run test:e2e` แนบตัวเลข
- [ ] รายงาน PASS/FAIL ≤ 40 บรรทัด · FAIL ส่งกลับ builder เจ้าของไฟล์
