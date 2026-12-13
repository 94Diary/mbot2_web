# ลองใช้แบบ guest + ทัวร์สอนในคอนโซล (design)

วันที่ 13 ธ.ค. 2569 · branch `feature/admin-dashboard` · สถานะ: ผู้ใช้อนุมัติแล้ว (13 ธ.ค. 2569 รวมทุกข้อในหัวข้อ 11 ตามที่แนะนำ) + แก้เพิ่ม: ข้อมูลตัวอย่างแบบนิ่งในคอนโซล guest (ข้อ 7.11)
contract กลาง: `docs/api.md` ส่วน "ลองใช้แบบ guest และทัวร์คอนโซล (2026-12-13)" · `docs/data-model.md` ส่วน "users.tour_done_at: migration 007" · `docs/roles-permissions.md` (บทบาท `trial`)
ต้องทำหลัง: `docs/superpowers/specs/2026-12-13-owner-dashboard-design.md` (ใช้ตาราง `daily_visits` และ `bumpDailyVisit` จาก spec นั้น)

## 0. คำศัพท์

| คำ | ความหมาย | ในโค้ด |
|---|---|---|
| ผู้เยี่ยมชม (guest) | คนที่ไม่ได้ล็อกอิน **ความหมายเดิมใน roles-permissions.md ไม่เปลี่ยน** | `roleKey(null) === 'guest'` |
| **ผู้ทดลองใช้ (trial)** | คนที่กดปุ่ม "ลองใช้แบบ guest" แล้วได้ session ชั่วคราว 2 ชม. | บทบาท `trial`, คุกกี้ `trial`, `req.trial` |
| ทดลองครั้งที่ X | เลขครั้งเปิดซิม (`sim_session`) จากงานรีเซ็ตซิม **ไม่เกี่ยวกับบทบาท trial** | `trialLabel()` ใน `lib/format.js` (ชื่อเดิม ไม่แก้) |

บนหน้าเว็บใช้คำว่า **"guest"** กับบทบาทใหม่ (ปุ่ม "ลองใช้แบบ guest", แถบ "คุณกำลังใช้แบบ guest") ไม่ใช้คำว่า "ทดลอง" เพื่อไม่ให้ปนกับ "ทดลองครั้งที่ X" · หน้าบทบาทในหลังบ้านใช้ป้าย "ผู้ทดลองใช้ (guest)"

## 1. เป้าหมาย

1. ปุ่ม **"ลองใช้แบบ guest"** ที่หน้าเข้าสู่ระบบและหน้าสมัคร → session ชั่วคราว 2 ชม. · ไม่มีแถวใน `users` · ไม่บันทึกข้อมูลของผู้ใช้ · จำกัดการสร้างต่อ IP · dashboard นับจำนวนรายวันได้
2. guest เข้าคอนโซลและอ่านบทเรียนได้ **แต่คอนโซลโหมด guest ไม่ต่อ WebSocket และไม่ได้สิทธิ์ `console.view`** (ข้อ 3.2) · คอนโซลแสดง **ข้อมูลตัวอย่างแบบนิ่ง** (หุ่น 3 ตัว แผนที่ที่สำรวจไปครึ่งหนึ่ง ทางแยก/ทางตันบางส่วน log ไม่กี่บรรทัด) ติดป้าย "ข้อมูลตัวอย่าง" ชัดเจน (ข้อ 7.11)
3. **ความปลอดภัยของหุ่น (critical)**: backend ปฏิเสธ `/sim/*` ทุกตัว (build/start/reset/stop/preview รวมทั้ง GET), `/mission/*`, `/telemetry/*`, WS และการบันทึกทุกแบบจาก session guest · มีเทสยิง API ตรง
4. **ทัวร์สอน** เริ่มที่หน้าเชื่อมหุ่นแล้วต่อที่หน้าควบคุม: ถาม "เริ่มสอน / ข้าม" → จอมืดแล้วส่องทีละจุด มีหน้าต่างข้อความ ปุ่ม ถัดไป/ย้อน/ข้าม · ทำเองไม่เพิ่ม library · ใช้ได้ที่ 360px · คีย์บอร์ด (Esc = ข้าม) · `prefers-reduced-motion` · design tokens
5. สมาชิกเห็นทัวร์อัตโนมัติครั้งแรกครั้งเดียว จำที่ server (`users.tour_done_at`) · มีปุ่ม "ดูทัวร์อีกครั้ง" · guest จำใน `sessionStorage`
6. **คลิประบบ** อยู่ในหน้าคอนโซลแยกจากทัวร์ เปิดดูเอง · ไฟล์ `frontend/public/tour/*.mp4` · muted/loop/playsinline · ไม่มีไฟล์ = ข้อความแทน
7. **ปุ่มรันของ guest**: "กำลังเปิดซิม…" 1.5 วินาที (หน้าเว็บอย่างเดียว ไม่ยิง `/sim`) → หน้าเดโม `/console/demo` ที่บอกชัดว่าเป็นเดโม
8. `docs/decisions.md`: ระยะยาวใช้ตัวเชื่อม (agent) บนเครื่องผู้ใช้เป็นทางหลักในการรันซิม · ซิมบนเซิร์ฟเวอร์ (`sim/runner.js`) เป็นของชั่วคราว · guest ไม่ได้ใช้ซิมจริงทั้งสองแบบ

## 2. ไม่ทำในรอบนี้

- คลิปในหน้าหลัก (รอบปรับ UI) · ปุ่ม guest ในหน้าหลัก (รอบปรับ UI เช่นกัน · ตอนนี้ปุ่ม "เปิดคอนโซล" พาไปหน้าเข้าสู่ระบบซึ่งมีปุ่ม guest แล้ว)
- คลิปในทัวร์ · ทัวร์หลายชุด/หลายเวอร์ชัน · ทัวร์ในหน้าอื่นนอกจาก `/console/connect` และ `/console/control`
- endpoint ล้าง `tour_done_at` (ปุ่ม "ดูทัวร์อีกครั้ง" เปิดทัวร์ได้เลยโดยไม่ต้องล้าง)
- ข้อมูลตัวอย่างที่ขยับเอง (animation/replay) · ข้อมูลตัวอย่างฝั่ง backend หรือผ่าน WS (ข้อมูลตัวอย่างเป็นค่าคงที่ในหน้าเว็บเท่านั้น ข้อ 7.11)
- guest อ่านบทเรียนสำหรับสมาชิก (`audience = 'members'`) · guest ถูกปฏิบัติเหมือนผู้เยี่ยมชมในทุก endpoint สาธารณะ
- ตัวเชื่อมเครื่อง (agent) และการรันซิมบนเครื่องผู้ใช้ (บันทึกเป็นทิศทางใน decisions.md เท่านั้น)
- รหัสเชิญเปิดสิทธิ์ซิม/หุ่นจริง (memory: invite-gated sim idea ยังพักไว้)

## 3. Approaches

### 3.1 เก็บ session guest ที่ไหน
- **A. หน่วยความจำของ backend (`Map` ใน `auth/trials.js`) (เลือก)**
  - ตรงกับ "ไม่มีแถวถาวร ไม่บันทึกอะไร" ที่สุด · ไม่ต้อง migration · มีเพดานจำนวนและล้างตัวหมดอายุเองแบบ `rateLimit.js`
  - ข้อเสีย: restart backend = session guest หายทั้งหมด (คนนั้นกดใหม่ได้) · ใช้ได้กับ backend process เดียว ซึ่งเป็นแบบนี้อยู่แล้ว (rclnodejs, runner, rate limit อยู่ใน process เดียว)
- B. ตาราง `trial_sessions` ในฐานข้อมูล: อยู่รอดข้าม restart แต่เพิ่ม migration ทั้งสองฐาน + งานล้างแถวหมดอายุ + เป็นข้อมูลที่ "บันทึก" → ไม่เลือก
- C. คุกกี้เซ็นชื่อ (stateless): ต้องมีความลับใหม่ใน `.env` · เพิกถอนไม่ได้ · จำกัดจำนวน session ที่ใช้งานพร้อมกันไม่ได้ → ไม่เลือก

### 3.2 guest ต่อ WebSocket ไหม
- **A. ไม่ต่อ ไม่ได้ `console.view` (เลือก)** คอนโซลโหมด guest ใช้ **ข้อมูลตัวอย่างแบบนิ่ง** ที่อยู่ในโค้ดหน้าเว็บ (`connection: 'trial'`, `sample: true`) แทน `EMPTY_SNAPSHOT` · shape เดียวกับ snapshot จริง component คอนโซลจึงไม่ต้องรู้ว่าเป็นตัวอย่าง ยกเว้นจุดติดป้าย (ข้อ 7.11)
  - ซิมบนเซิร์ฟเวอร์ตอนนี้มีชุดเดียวใช้ร่วมกัน ถ้า guest ต่อ WS จะเห็นซิมสดและ log ของสมาชิกคนอื่นทันที → ขัดกับ decisions.md ข้อ 7 "ไม่มีการดูภารกิจสดของคนอื่น" และเปิดช่องให้คนไม่ระบุตัวตนอ่าน log/Terminal ของเครื่องเซิร์ฟเวอร์
  - backend ไม่ต้องแก้ WS เลย: ไม่มีคุกกี้ `sid` = `user` null = ถูกปฏิเสธ 401 อยู่แล้ว
- B. ให้ `console.view` แล้วต่อ WS: ต้องแยก "ดู" ออกจาก "ดูของคนอื่น" ใน WS ทั้งระบบ · เกินขอบเขต → ไม่เลือก

### 3.3 guest อยู่ใน `req` อย่างไร
- **A. `req.user` = null เหมือนเดิม + `req.trial = { expires_at }` (เลือก)** ทุก `requirePerm` / `requireLogin` ปฏิเสธ guest เองโดยปริยาย (default deny) · endpoint ใหม่ในอนาคตก็ปลอดภัยโดยไม่ต้องจำ · แก้แค่รหัส error ให้ต่างจากคนไม่ล็อกอิน (403 `TRIAL_NOT_ALLOWED` แทน 401) เพื่อไม่ให้หน้าเว็บเด้งไปหน้า login
- B. ใส่ผู้ใช้ปลอมใน `req.user` (`{ id: 'trial:…', role: 'trial' }`): โค้ดเดิมหลายที่เขียน `req.user.id` ลงฐานข้อมูลหลังผ่าน `requireLogin` (เช่น lesson progress) → เสี่ยงบันทึกข้อมูลด้วย id ปลอม → ไม่เลือก

### 3.4 ทัวร์
- **A. component `ui/Tour.jsx` ทำเอง: กล่องส่อง `position: fixed` + `box-shadow: 0 0 0 100vmax var(--overlay)` + popover (เลือก)** ไม่มี dependency · กล่องเดียวทำได้ทั้งจอมืดและช่องสว่าง
- B. SVG mask เต็มจอ: เจาะช่องโค้งได้สวยกว่าแต่โค้ดมากกว่า และต้องคำนวณใหม่ทุก resize เท่ากัน → ไม่เลือก
- C. library (driver.js, react-joyride): ผู้ใช้ห้าม → ไม่ใช้

## 4. การทำงาน (backend)

### 4.1 `auth/trials.js` (ใหม่)
```js
export const TRIAL_COOKIE = 'trial';
export const TRIAL_TTL_MS = 2 * 60 * 60 * 1000;      // 2 ชม. นับจากตอนสร้าง ไม่ต่ออายุ
export const TRIAL_MAX_ACTIVE = 1000;                 // session guest ที่ยังไม่หมดอายุพร้อมกันสูงสุด
export function createTrialStore({ now = Date.now, ttlMs = TRIAL_TTL_MS, maxActive = TRIAL_MAX_ACTIVE } = {})
// → { create(): { token, expires_at } | null,   // null = เต็ม
//     find(token): { expires_at } | null,
//     revoke(token): void,
//     size(): number }
export function trialCookie(token, secure)            // trial=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200[; Secure]
export function clearedTrialCookie(secure)            // trial=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0[; Secure]
```
- token = `randomBytes(32).toString('base64url')` · key ใน Map = sha256 hex ของ token (เหมือน `sessions.js`) · เก็บแค่ `expiresAt` (ms) ไม่เก็บ IP/UA
- `find` ตรวจรูปแบบ token แบบ `userForToken` (string 20–128 ตัว) · หมดอายุ = ลบแล้วคืน null
- `create` ล้างตัวหมดอายุก่อน · ถ้ายัง ≥ `maxActive` คืน null
- `createApp({ trials = createTrialStore() })` · เทสฉีด store ที่มีนาฬิกาปลอมได้

### 4.2 middleware (`auth/middleware.js`)
- `attachUser(db, trials)`: หลังหา `req.user` แล้ว `req.trial = req.user ? null : trials.find(cookie trial)`
- `requirePerm(key)` และ `requireLogin`: ถ้าไม่ผ่านและ `!req.user && req.trial` → `403 TRIAL_NOT_ALLOWED` `โหมด guest ทำสิ่งนี้ไม่ได้ สมัครสมาชิกเพื่อใช้งานจริง` · กรณีอื่นเหมือนเดิม (401/403)
- `can(user, key)` ไม่เปลี่ยน · `ROLE_PERMISSIONS.trial = []` (สิทธิ์ฝั่ง server ว่างทั้งหมด ใช้แสดงในหน้าบทบาท)
- `maintenanceGate`: guest = ผู้เยี่ยมชม (ไม่แก้)

### 4.3 สิ่งที่ guest ทำได้/ไม่ได้ที่ server

| กลุ่ม | ผล |
|---|---|
| `GET /site`, `/site/status`, `/announcements/active`, `/lessons`, `/lessons/:slug` (ทั่วไป), `/search`, `POST /contact`, `POST /consent` | เหมือนผู้เยี่ยมชม (บทเรียนสมาชิกยังล็อก · การนับ `lesson_views` แบบ hash IP เดิมยังทำงานเหมือนผู้เยี่ยมชม) |
| `GET /me`, `POST/DELETE /auth/trial`, `/auth/login`, `/auth/signup/*`, `/auth/google/*` | ใช้ได้ |
| `/sim/*` ทุกตัว, `/mission/*`, `/missions*`, `/telemetry/*`, `/me/*` (ยกเว้น `GET /me`), `PATCH /me`, `/lessons/:id/progress`, `/admin/*` | **403 `TRIAL_NOT_ALLOWED`** · ไม่มีอะไรถูกเรียก/เขียน |
| `WS /ws/telemetry` | **ปฏิเสธ 401** (ไม่มี `sid`) ไม่แก้โค้ด WS |

### 4.4 POST /auth/trial
1. `req.user` มีค่า → 409 `CONFLICT` `ออกจากระบบก่อนจึงจะลองใช้แบบ guest ได้`
2. `req.trial` มีค่า (คุกกี้เดิมยังใช้ได้) → 200 คืนอันเดิม ไม่สร้างใหม่ ไม่นับ ไม่กิน rate limit
3. `settings.maintenance` → 503 `MAINTENANCE` (เส้นทาง `/auth/*` ผ่าน maintenanceGate ได้ จึงต้องเช็กเอง)
4. rate limit `[['trial-ip', req.ip, 5, 3600000]]` (rateLimit ตัวเดียวกับ router auth) → 429 `RATE_LIMITED` + `Retry-After`
5. `trials.create()` คืน null → 429 `RATE_LIMITED` (ข้อความเดียวกัน `Retry-After: 60`)
6. `bumpDailyVisit(db, 'trials')` · ถ้า throw → `trials.revoke(token)` แล้วโยนต่อ (500) ไม่ส่งคุกกี้
7. ตอบ 201 + `Set-Cookie: trialCookie(token, cookieSecure)`
- ไม่เขียน audit (ไม่มีผู้กระทำ · จะท่วม audit · ตัวเลขอยู่ใน `daily_visits` แล้ว) เหมือนที่ login สำเร็จไม่เขียน audit
- ไม่ขึ้นกับโหมดสมัคร (`registration`) · ถ้าปิดรับสมัคร หน้าเดโมซ่อนปุ่มสมัคร

### 4.5 DELETE /auth/trial
`trials.revoke(token)` (ถ้ามี) + `Set-Cookie: clearedTrialCookie` → 204 เสมอ

### 4.6 เมื่อ guest ล็อกอินหรือสมัคร
| เส้นทาง | ถ้ามี `req.trial` |
|---|---|
| `POST /auth/signup/complete` สำเร็จ | `bumpDailyVisit(db, 'trial_signups')` → `trials.revoke` → append `clearedTrialCookie` |
| `GET /auth/google/callback` ที่ `result.created` | เหมือนบรรทัดบน |
| `/auth/google/callback` ที่ไม่ได้สร้างบัญชี, `POST /auth/login` สำเร็จ | `trials.revoke` → append `clearedTrialCookie` (ไม่นับ) |
- ต้องใช้ `res.append('Set-Cookie', …)` ทั้งคุกกี้ session และคุกกี้ guest (ตอนนี้ login และ signup complete ใช้ `res.set` ซึ่งจะเขียนทับ)
- `bumpDailyVisit` ล้ม → log `console.error('Trial signup count failed:', code)` แล้วทำต่อ (การสมัครสำคัญกว่าตัวเลข)

### 4.7 POST /me/tour/done
- `requireLogin` (guest → 403 `TRIAL_NOT_ALLOWED`) · rate limit `[['tour-user', req.user.id, 20, 900000]]`
- `UPDATE users SET tour_done_at = ? WHERE id = ? AND tour_done_at IS NULL` (ครั้งแรกเท่านั้น เรียกซ้ำไม่เปลี่ยนเวลา)
- ตอบ 200 `{ user, permissions }` (`publicUser` มี `tour_done_at`)
- ไม่เขียน audit: เป็นค่าการแสดงผลของผู้ใช้เอง ไม่ใช่ข้อมูลหลังบ้าน (แบบเดียวกับ `/me/robot-prefs`)

## 5. API contract

### 5.1 POST /api/v1/auth/trial
perm: – (ไม่ได้ล็อกอิน) · Origin policy เดิม (ต้องมี Origin ที่อนุญาต) · body ไม่อ่าน (ส่ง `{}` ได้)

response 201 (สร้างใหม่) / 200 (มีอยู่แล้ว):
```json
{ "user": null, "permissions": [], "trial": { "expires_at": "2026-12-13T10:00:00.000Z" } }
```
header (201 เท่านั้น): `Set-Cookie: trial=Qm9yZW1fc2Vzc2lvbl90b2tlbl9leGFtcGxlX29ubHk; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200`

errors:
| status | code | เมื่อ |
|---|---|---|
| 409 | CONFLICT | ล็อกอินอยู่แล้ว |
| 429 | RATE_LIMITED | เกิน 5 ครั้ง/ชม./IP หรือ session guest เต็ม 1000 · มี `Retry-After` |
| 503 | MAINTENANCE | โหมดปิดปรับปรุง |
| 403 | FORBIDDEN | Origin ไม่อนุญาต (origin policy เดิม) |

### 5.2 DELETE /api/v1/auth/trial
perm: – · → 204 + `Set-Cookie: trial=; …; Max-Age=0` · ไม่มี error นอกจาก origin policy

### 5.3 GET /api/v1/me (เพิ่ม 1 ฟิลด์)
```json
{ "user": null, "permissions": [], "trial": { "expires_at": "2026-12-13T10:00:00.000Z" } }
```
- `trial`: `{ expires_at }` เมื่อไม่ได้ล็อกอินและคุกกี้ guest ใช้ได้ · `null` ในกรณีอื่นทั้งหมด (รวมตอนล็อกอินแล้ว)
- response ของ `/auth/login`, `/auth/signup/complete`, `PATCH /me`, `POST /me/tour/done` ไม่มีฟิลด์ `trial` (หน้าเว็บถือว่า undefined = null)

### 5.4 user object (เพิ่ม 1 ฟิลด์)
```json
{ "id": "…", "display_name": "นก", "…": "…", "tour_done_at": null }
```
`tour_done_at`: ISO 8601 UTC หรือ null (= ยังไม่เคยจบ/ข้ามทัวร์ → หน้าเว็บถามตอนเข้า `/console/connect`)

### 5.5 POST /api/v1/me/tour/done
perm: login · body ไม่อ่าน
response 200:
```json
{ "user": { "id": "…", "tour_done_at": "2026-12-13T08:01:02.000Z", "…": "…" }, "permissions": ["console.view", "console.stop", "console.use", "history.own"] }
```
errors: 401 `UNAUTHENTICATED` · 403 `TRIAL_NOT_ALLOWED` · 429 `RATE_LIMITED`

### 5.6 รหัส error ใหม่
`403 TRIAL_NOT_ALLOWED` · message `โหมด guest ทำสิ่งนี้ไม่ได้ สมัครสมาชิกเพื่อใช้งานจริง` · ใช้กับทุก endpoint ที่ต้องล็อกอิน/มีสิทธิ์เมื่อผู้เรียกเป็น guest

### 5.7 GET /api/v1/admin/roles
`roles[].key` = `['guest', 'trial', 'member', 'admin', 'owner']` · `trial` มี `count: null`, `permissions: []`

### 5.8 WebSocket / ROS
ไม่มีชนิดข้อความใหม่ · ไม่มี topic/service ใหม่ · guest ไม่ได้ต่อ WS

ไม่มี pagination ในส่วนนี้ (ไม่มีรายการ)

## 6. ข้อมูล

### 6.1 `users.tour_done_at` (migration 007)
| คอลัมน์ | ชนิด | ใครเขียน | ใครอ่าน |
|---|---|---|---|
| `users.tour_done_at` | TEXT null ได้ · แถวเดิม = null | `POST /me/tour/done` เท่านั้น | `publicUser` → user object |

- แถวเดิมทุกแถวได้ null → **สมาชิกเดิมทุกคนจะเห็นคำถามทัวร์ 1 ครั้ง** (ตั้งใจ: ทัวร์เป็นของใหม่สำหรับทุกคน)
- ไม่มี index (อ่านทีละแถวด้วย PK)

### 6.2 Postgres: `backend/migrations/postgres/007_tour_done.sql` (ไฟล์ใหม่ ห้ามแก้ 001–006)
```sql
-- Console tour (2026-12-13): remember when a member finished or skipped the tour. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_done_at TEXT;
COMMIT;
```
- `assertSchemaCurrent(db)` เพิ่มรายการที่ 4: ไม่พบ `users.tour_done_at` → throw
  `ฐานข้อมูล Supabase ยังไม่มีคอลัมน์ users.tour_done_at: ต้องรัน migration 007 ก่อน (backend/migrations/postgres/007_tour_done.sql)`

### 6.3 SQLite
- `schema.sql`: ใน `CREATE TABLE users` เพิ่ม `tour_done_at TEXT,` ก่อน `created_at`
- `db/index.js` `additions.users` เพิ่ม `tour_done_at: 'TEXT'`
- `upgradeUsersTable` ไม่ต้องแก้ (คัดลอกเฉพาะคอลัมน์เดิม คอลัมน์ใหม่ได้ null)

### 6.4 ระบบสำรองข้อมูล
`LEGACY_COLUMN_DEFAULTS.users` เพิ่ม `tour_done_at: null`

### 6.5 `daily_visits` (จาก spec dashboard)
guest เขียน `trials` (ข้อ 4.4) และ `trial_signups` (ข้อ 4.6) ผ่าน `bumpDailyVisit` · ไม่มีการเปลี่ยนโครงตาราง

### 6.6 ฝั่งเบราว์เซอร์
| ที่เก็บ | key | ค่า | ใคร |
|---|---|---|---|
| คุกกี้ HttpOnly | `trial` | token (หน้าเว็บอ่านไม่ได้) | backend |
| `sessionStorage` | `mbot2.tour_done` | `'1'` | guest เท่านั้น · หายเมื่อปิดแท็บ |

คุกกี้ `trial` เป็นคุกกี้ที่จำเป็นต่อการทำงาน (ไม่ใช่สถิติ) จึงไม่ต้องขอความยินยอมในแบนเนอร์ PDPA · ให้เพิ่มบรรทัดในหน้า `/privacy` รอบรีดีไซน์ (ไม่อยู่ในรอบนี้)

## 7. หน้าเว็บ

### 7.1 auth state (`lib/AuthProvider.jsx`)
- state เพิ่ม `trial` (`{ expires_at } | null`) และ `trialExpired` (boolean)
- `isTrial = !user && Boolean(trial)`
- `startTrial()` → `POST /auth/trial` → `update(me)` · `endTrial()` → `DELETE /auth/trial` → `update({ user: null, permissions: [], trial: null })`
- ตั้ง timer ที่ `expires_at + 1000ms` → `refresh()` · ถ้าก่อนหน้ามี trial แต่ผลใหม่ไม่มี → `trialExpired: true`
- `update(me)` จาก login/สมัคร (ไม่มีฟิลด์ trial) → `trial: null`
- `lib/auth.jsx`: `ROLE_LABEL.trial = 'ผู้ทดลองใช้ (guest)'`

### 7.2 guard และ route
- `layouts/guards.jsx` เพิ่ม `RequireConsole`: ผ่านเมื่อ `user && can('console.view')` หรือ `isTrial` · ไม่ล็อกอิน → `/login` พร้อม `state.from` (และ `state.trialExpired` ถ้าหมดเวลา) · `needs_display_name` → `/welcome` แบบเดิม · ล็อกอินแต่ไม่มีสิทธิ์ → Gate เดิม
- `main.jsx`: route `console` ใช้ `RequireConsole` แทน `RequirePerm perm="console.view"` · เพิ่ม `console/demo` → `Demo`
- `ConsoleHome`: guest → `/console/connect` เสมอ

### 7.3 telemetry (`lib/TelemetryProvider.jsx`)
- guest → ไม่เปิด WebSocket · ค่า `connection: 'trial'`, `sample: true` + `trialSample()` (ข้อ 7.11) แทน `EMPTY_SNAPSHOT` · `lines` ว่าง · สร้างครั้งเดียวตอน mount (`useMemo`/`useState` initializer) ไม่มี timer · ยังเป็น provider ตัวเดียวของคอนโซล
- สมาชิก → `sample: false` เสมอ (เพิ่มฟิลด์ใน value ของ context)

### 7.4 ConsoleLayout
- `LinkStatus` เมื่อ `connection === 'trial'`: `Pill tone="blue"` `โหมด guest`
- `ConsoleBanners` เมื่อ `trial`: `Banner tone="info" icon="user"` ข้อความ
  `คุณกำลังใช้แบบ guest · หุ่น แผนที่ และ log เป็นข้อมูลตัวอย่าง · รันซิมและบันทึกไม่ได้ · หมดเวลา <HH:mm> น.` + ลิงก์ `สมัครสมาชิก` (`/register`, ซ่อนเมื่อ `site.registration !== 'open'`) + ปุ่มลิงก์ `ออกจากโหมด guest` (`endTrial()` แล้วไป `/`)
- `StopAll` ปิดอยู่แล้วเพราะไม่มี `console.stop` (ไม่แก้)

### 7.5 หน้าที่ guest ใช้ไม่ได้
`History`, `MissionDetail`: guest → `Gate icon="lock"` title `ประวัติสำหรับสมาชิก` body `สมัครสมาชิกเพื่อบันทึกภารกิจและดูย้อนหลัง` action ปุ่ม `สมัครสมาชิก` (ซ่อนเมื่อปิดรับสมัคร) · **ไม่ยิง API** · component กลาง `features/console/TrialGate.jsx`
`Control`, `Team`: แสดงข้อมูลตัวอย่างผ่าน component เดิม + ป้ายตามข้อ 7.11 · ปุ่มทุกปุ่ม (จบภารกิจ, รีเซ็ต, หยุดทุกตัว, บันทึก) ปิดอยู่แล้วเพราะ `sim.state = 'idle'` และไม่มีสิทธิ์ · ไม่เรียก API

### 7.6 หน้าเชื่อมหุ่น (`/console/connect`) โหมด guest
- ไม่เรียก `/sim/worlds` · ใช้รายการสนามคงที่ = key ของ `SUPPORTED` เดิม (`mbot2_seed7_maze`, `Map1_Walled`, `MapSwarm1`, `MapReal1`)
- ซ่อนปุ่ม `ดูคำสั่งที่จะรัน` (ต้องเรียก `/sim/preview`)
- Notice ฟ้าเหนือฟอร์ม: `โหมด guest: กดรันเพื่อดูว่าจะเกิดอะไรขึ้น ระบบจะไม่เปิดซิมจริง`
- กด `รันซิม N ตัว` → ปุ่ม `loading` ข้อความ `กำลังเปิดซิม…` 1500 ms → `navigate('/console/demo', { state: { count, world } })` · **ไม่เรียก `api()` เลย** · ออกจากหน้าก่อนครบเวลา = ยกเลิก timer
- ความคืบหน้าแสดง `กดรันซิมแล้วขั้นตอนจะขึ้นที่นี่` แบบเดิม

### 7.7 หน้าเดโม (`/console/demo`, `pages/console/Demo.jsx`)
| ส่วน | ข้อความ |
|---|---|
| หัว | `นี่คือสิ่งที่จะเกิดขึ้นเมื่อคุณรันจริง` + `Pill tone="blue"` `เดโม · ไม่ได้รันซิมจริง` |
| Notice ฟ้า | `หน้านี้เป็นตัวอย่าง คลิปด้านล่างอัดไว้ล่วงหน้า ไม่ได้เปิดซิมหรือสั่งหุ่นตัวไหนให้คุณ` |
| ที่คุณเลือก | `ถ้ารันจริง: หุ่น <count> ตัว · สนาม <world>` (จาก `location.state` · ไม่มี = ไม่แสดงบรรทัดนี้) |
| คลิป | `ClipPlayer` ไฟล์ `run-sim.mp4` · `autoPlay` เฉพาะเมื่อไม่ได้ตั้ง reduced motion · muted loop playsInline controls |
| ชวนสมัคร | `สมัครสมาชิกฟรีเพื่อรันซิมจริง ดูหุ่นสำรวจสด และบันทึกผลแต่ละรอบไว้ดูภายหลัง` |
| ปุ่ม | `สมัครสมาชิก` (primary → `/register`) · `กลับไปคอนโซล` (→ `/console/connect`) · ปิดรับสมัคร → แทนปุ่มสมัครด้วยข้อความเล็ก `ตอนนี้ปิดรับสมัครชั่วคราว` |
- สมาชิกที่เปิด URL นี้เองเห็นหน้าเดียวกันแต่ไม่มีปุ่มสมัคร

### 7.8 คลิประบบ (`features/console/SystemClips.jsx` + `clips.js`)
```js
export const CLIPS = [
  { file: 'run-sim.mp4', title: 'รันซิมจนหุ่นเริ่มวิ่ง', text: 'เลือกจำนวนหุ่นและสนาม กดรัน แล้วรอ build → Gazebo → เชื่อมเว็บ' },
  { file: 'control.mp4', title: 'ดูแผนที่และ log ระหว่างสำรวจ', text: 'เลือกหุ่นที่การ์ดด้านบน แผนที่และ log จะตามหุ่นตัวนั้น' },
  { file: 'save-reset.mp4', title: 'จบภารกิจ บันทึก หรือรีเซ็ต', text: 'กดจบเพื่อบันทึกผล หรือรีเซ็ตให้หุ่นกลับจุดเริ่มโดยไม่ปิดซิม' },
];
```
- การ์ดในหน้าเชื่อมหุ่น (ใต้สองการ์ดเดิม) หัว `คลิประบบ` + `data-tour="clips"` · แต่ละคลิปเป็นปุ่ม `เปิดคลิป: <title>` · กดแล้วแสดง `ClipPlayer` ของคลิปนั้น (เปิดได้ทีละคลิป) · ไม่โหลดวิดีโอจนกว่าจะกด
- `ClipPlayer({ file, title, text, autoPlay = false })`: `<video src={'/tour/' + file} muted loop playsInline controls preload="metadata">` · event `error` → แสดงกล่องแทน: ไอคอน + `ยังไม่มีคลิป "<title>"` + `text`
- `frontend/public/tour/.gitkeep` (ไฟล์ว่าง) · ไฟล์ .mp4 ผู้ใช้ใส่เองภายหลัง

### 7.9 ทัวร์
**`ui/Tour.jsx`** (ทั่วไป ไม่รู้จัก domain)
```jsx
<Tour steps={[{ target: 'sim-run', title: '…', body: '…' }]} onClose={(reason) => {}} />
// reason: 'done' (กดเสร็จที่ขั้นสุดท้าย) | 'skip' (ปุ่มข้าม หรือ Esc)
```
- target = ค่าของ `data-tour` · ตอนเริ่มและทุกครั้งที่เปลี่ยนขั้น ข้ามขั้นที่หา element ไม่เจอ · ไม่เหลือขั้นเลย = `onClose('done')`
- render ผ่าน portal: กล่องส่อง `.tour-hole` (`position: fixed`, ขอบ +8px รอบ target, `border-radius: var(--r-field)`, `box-shadow: 0 0 0 100vmax var(--overlay)`, `pointer-events: none`) + ชั้นกันคลิก `.tour-block` (fixed inset 0 โปร่งใส คลิกแล้วไม่ทำอะไร) + popover `.tour-pop`
- z-index: `.tour-block` 90, `.tour-hole` 91, `.tour-pop` 92 (สูงกว่า `.overlay` 80, header 30, `.cnav` 25)
- popover: `role="dialog"` `aria-modal="true"` `aria-labelledby` → หัวข้อ · บรรทัดบน `<ขั้น> / <ทั้งหมด>` · หัวข้อ · ข้อความ · ปุ่ม `ข้าม` (ซ้าย) · `ย้อน` (ปิดที่ขั้นแรก) · `ถัดไป` หรือ `เสร็จ` (ขั้นสุดท้าย, primary)
- ตำแหน่ง: ใต้ target ถ้าที่ว่างพอ ไม่งั้นเหนือ target · กว้าง `min(360px, 100vw − 24px)` · จอแคบ ≤ 480px (`matchMedia('(max-width: 480px)')`) → popover ติดขอบล่างเต็มความกว้าง (ยกเว้นตอน target อยู่ครึ่งล่างของจอ → ติดขอบบน)
- คำนวณตำแหน่งใหม่เมื่อ `resize` และ `scroll` (capture) · ก่อนส่องแต่ละขั้น `target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })`
- คีย์บอร์ด: `Esc` = ข้าม · `→` = ถัดไป/เสร็จ · `←` = ย้อน · `Tab` วนอยู่ในปุ่มของ popover · เปิดแล้ว focus ปุ่มหลัก · ปิดแล้วคืน focus ให้ element เดิม
- reduced motion: ไม่มี transition ของกล่องส่อง/popover (ใช้ media query ใน CSS) และ scroll แบบ `auto`
- สีและระยะจาก tokens เท่านั้น (`--overlay`, `--panel`, `--line`, `--r-modal`, `--shadow-modal`, `--focus-ring`)

เพิ่มใน `ui/Tour.jsx`: step มีฟิลด์เสริม `page` (ui ไม่ตีความ) · prop `onStep(step)` ถูกเรียกก่อนหา target ของแต่ละขั้น · หา target ไม่เจอ → รอด้วย `requestAnimationFrame` ได้นานสุด 1000 ms แล้วจึงข้ามขั้น (ให้หน้าใหม่ render ทัน)

**`features/console/ConsoleTour.jsx`** (ผูกกับคอนโซล) วางใน `ConsoleLayout` (อยู่ข้ามหน้าในคอนโซล)
- `onStep(step)`: ถ้า `step.page` ไม่ตรง `location.pathname` → `navigate(step.page)`
- ถามอัตโนมัติเฉพาะเมื่ออยู่ที่ `/console/connect` และ: สมาชิก `user.tour_done_at === null` · guest `sessionStorage['mbot2.tour_done'] !== '1'` · ไม่ถามเมื่อซิมกำลังทำงาน (`SIM_ACTIVE`)
- กล่องถาม: `Modal` title `ให้พาดูคอนโซลไหม` · ข้อความ `ใช้เวลาไม่ถึง 1 นาที จะพาดูทีละส่วนว่าแต่ละปุ่มทำอะไร` · ปุ่ม `เริ่มสอน` (primary) / `ข้าม` · ปิด Modal ด้วย Esc/คลิกนอก = ข้าม
- จบทุกแบบ (ข้ามที่กล่องถาม, ข้ามระหว่างทัวร์, เสร็จ) → บันทึกว่าเห็นแล้ว: สมาชิก `POST /me/tour/done` แล้ว `update(me)` (ล้มเหลว = เงียบ ไม่ toast · รอบหน้าถามใหม่) · guest เขียน `sessionStorage`
- ปุ่ม `ดูทัวร์อีกครั้ง` (`Button size="sm" icon="info"` ในแถวหัวคอนโซลข้าง `LinkStatus` ทุกหน้าในคอนโซล) → เริ่มทัวร์ทันทีจากขั้นที่ 1 (พากลับหน้าเชื่อมหุ่นเอง) ไม่ถาม ไม่เรียก API
- จบทัวร์ทุกแบบ (เสร็จ หรือข้ามระหว่างทัวร์) → `navigate('/console/connect')` กลับหน้าเชื่อมหุ่น (หน้าก่อนรันซิม) เสมอ · ผู้ใช้ตัดสิน 2026-12-13
- สมาชิกที่ไม่มีภารกิจ: หน้าควบคุมแสดง Gate เดิม → ขั้น 8–10 หา target ไม่เจอและถูกข้าม (ตั้งใจ)

ขั้นของทัวร์ (`features/console/consoleTour.js`) — ข้อความตรงตามนี้:
| # | page | target (`data-tour`) | วางที่ | title | body |
|---|---|---|---|---|---|
| 1 | `/console/connect` | `nav` | `<nav className="cnav">` ใน ConsoleLayout | เมนูคอนโซล | สลับไปหน้า ควบคุม เชื่อมหุ่น ประวัติ และหุ่นของทีม ได้จากแถบนี้ |
| 2 | `/console/connect` | `sim-count` | field จำนวนหุ่น | จำนวนหุ่น | เลือกว่าจะให้หุ่นกี่ตัวช่วยกันสำรวจเขาวงกต |
| 3 | `/console/connect` | `sim-world` | Select สนาม | สนาม | เลือกเขาวงกตที่จะใช้ในซิม แต่ละสนามมีจำนวนเป้าหมายต่างกัน |
| 4 | `/console/connect` | `sim-options` | กลุ่ม ToggleRow | ตัวเลือกก่อนรัน | เปิด Build ใหม่เมื่อแก้โค้ดหุ่น และซ่อน Gazebo เพื่อประหยัดเครื่อง |
| 5 | `/console/connect` | `sim-run` | แถวปุ่มรันซิม | ปุ่มรันซิม | กดแล้วเว็บจะเปิดซิมให้ และพาไปหน้าควบคุมเองเมื่อหุ่นพร้อม |
| 6 | `/console/connect` | `progress` | การ์ดความคืบหน้า | ความคืบหน้า | ดูขั้น build → Gazebo → bridge → เชื่อมเว็บ และข้อความจาก Terminal ถ้ามีอะไรผิดจะบอกไฟล์และบรรทัดที่นี่ |
| 7 | `/console/connect` | `clips` | การ์ดคลิประบบ | คลิประบบ | อยากเห็นของจริงก่อน เปิดคลิปตัวอย่างดูได้ที่นี่ |
| 8 | `/console/control` | `robots` | `RobotPicker` ในหน้าควบคุม | การ์ดหุ่น | เลือกดูทุกตัวหรือทีละตัว แผนที่และ log ด้านล่างจะตามหุ่นที่เลือก แต่ละการ์ดบอกสถานะและแบตเตอรี่ |
| 9 | `/console/control` | `map` | การ์ดแผนที่ | แผนที่ | เส้นที่หุ่นวิ่งผ่าน จุดคือทางแยก กากบาทคือทางตัน สีเส้นคือหุ่นตัวแรกที่ผ่านทางนั้น |
| 10 | `/console/control` | `log` | การ์ด Log สด | Log สด | หุ่นเล่าว่ากำลังทำอะไร เช่น เจอทางแยก ถอยจากทางตัน หรือหลบให้เพื่อน |
| 11 | `/console/control` | `stop-all` | ปุ่ม `.estop` | หยุดทุกตัว | ปุ่มแดงนี้หยุดหุ่นทุกตัวทันที อยู่ตรงนี้ทุกหน้าในคอนโซล |

### 7.11 ข้อมูลตัวอย่างของ guest (`lib/trialSample.js`)
- `trialSample(now = Date.now()) → { health, sim, mission, map, logs }` ค่าคงที่ (เวลาเป็นค่าสัมพัทธ์กับ `now` ตอนสร้าง) · ไม่มี random · ไม่มี timer
- **shape ต้องตรงกับ snapshot จริง** (`console/service.js` → `buildMap` ใน `backend/src/missions/mapModel.js`, sim/mission object ใน api.md, log item จาก `store.addLog`):

```js
{
  health: { ros_node_running: true, team_state_fresh: true, ros_error: null },
  sim: { state: 'idle', steps: {}, world: 'mbot2_seed7_maze', robots: 3, headless: false, started_at: null, error: null,
         building_only: false, last_build_at: null, sim_session: null, attempt: null, reset_started_at: null, reset_available: false },
  mission: { phase: 'recording', world: 'mbot2_seed7_maze', robot_count: 3, started_at: iso(now - 154000), ended_at: null,
             started_by: null, result: null, goal_at: {}, analysis: null, sim_session: null, attempt: null },
  map: { version: 1, frame: 'world', start: [0, 0], goal: null, goals: [], goal_count: 1, all_goals_found: false,
         junctions: [{ id: 'J1', at: [0.5, 0], branches: 3, first_by: 'mbot1' }, …],
         dead_ends: [{ junction: null, at: [0.5, -1], by: 'mbot3' }, …],
         corners: [], open_stubs: [],
         paths: { mbot1: [[0, 0], [0.5, 0], [1, 0], …], mbot2: [...], mbot3: [...] },
         robots: { mbot1: { x: 1, y: 1, heading: 1.5708, state: 'FOLLOW' },
                   mbot2: { x: 0.5, y: 1, heading: 0, state: 'JUNCTION_SCAN' },
                   mbot3: { x: 0.5, y: -1, heading: -1.5708, state: 'REVERSING' } } },
  logs: [{ id: 1, at: iso(now - 150000), ns: 'team', level: 'info', msg: 'เริ่มสำรวจ หุ่น 3 ตัว' }, …],
}
```
- เนื้อหา: หุ่น 3 ตัว (`mbot1`–`mbot3`) · พิกัดอยู่บนตาราง 0.5 ม. ในสนามราว 3 × 3 ม. · เส้นรวม 20–30 จุด ครอบคลุมราวครึ่งสนาม · ทางแยก 4–6 จุด · ทางตัน 2–3 จุด · ยังไม่เจอเป้าหมาย (`goal: null`) · log 6–8 บรรทัด ภาษาไทย ระดับ `info`/`ok`/`warn` (ตัวอย่าง: `เจอทางแยก 3 ทาง`, `เจอทางตัน กำลังถอยกลับ`, `หลบให้ MBOT-1 ผ่านก่อน`)
- ทำไม `sim.state = 'idle'` + `mission.phase = 'recording'`: หน้าควบคุมแสดงแผนที่/การ์ด/log (ไม่เข้า Gate "ไม่มีภารกิจ") · หน้าเชื่อมหุ่นไม่ถูกล็อกเพราะ `SIM_ACTIVE` เป็น false · แผนที่ไม่มีวง ping (`live` false) · ปุ่มควบคุมทุกปุ่มปิด
- **ป้าย "ข้อมูลตัวอย่าง"** (อ่าน `sample` จาก `useTelemetry()`):
  - หน้าควบคุม: Pill สถานะในหัวภารกิจถูกแทนด้วย `Pill tone="blue"` `ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง` · หัวการ์ดแผนที่และการ์ด Log มี `Pill tone="blue"` `ตัวอย่าง`
  - หุ่นของทีม: `Notice tone="blue"` เหนือรายการ `หุ่นในหน้านี้เป็นข้อมูลตัวอย่าง ไม่ใช่หุ่นจริง`
  - Banner ทุกหน้า (ข้อ 7.4) บอกว่าหุ่น แผนที่ และ log เป็นข้อมูลตัวอย่าง
- `RobotPicker` ใส่ `data-tour="robots"` · การ์ดแผนที่ `data-tour="map"` · การ์ด Log `data-tour="log"` (ใส่ทุกโหมด สมาชิกใช้ทัวร์เดียวกัน)

### 7.10 ปุ่ม "ลองใช้แบบ guest" (`pages/Auth.jsx` → `features/auth/TrialEntry.jsx`)
- อยู่ในหน้า `/login` (ไม่ใช่ `/admin/login`) และ `/register` ใต้ฟอร์ม คั่นด้วยเส้น `หรือ`
- ปุ่ม `ลองใช้แบบ guest` (variant default, icon `play`) + บรรทัดเล็ก `ไม่ต้องสมัคร ใช้ได้ 2 ชั่วโมง ยังรันซิมจริงและบันทึกผลไม่ได้`
- กด → `startTrial()` → `navigate('/console/connect')` · 429 → `Notice tone="warn"` ข้อความจาก API · 409 (ล็อกอินอยู่) → `navigate('/console')` · 503 → ข้อความจาก API
- `/login` ที่มี `state.trialExpired` → `Notice tone="warn"` `หมดเวลาใช้แบบ guest แล้ว สมัครสมาชิก หรือกดลองใช้ใหม่ได้` เหนือฟอร์ม
- ซ่อนปุ่มเมื่อ `site.maintenance`

## 8. สถานะของหน้าจอ

| หน้า / สถานะ | แสดง |
|---|---|
| ปุ่ม guest · กำลังสร้าง | ปุ่ม `loading` |
| ปุ่ม guest · 429 / 503 | Notice warn ข้อความจาก API · ปุ่มกดซ้ำได้ |
| คอนโซล · guest | Banner ข้อ 7.4 ทุกหน้า · LinkStatus `โหมด guest` · ปุ่มหยุดทุกตัว disabled |
| ควบคุม / หุ่นของทีม · guest | ข้อมูลตัวอย่างนิ่ง (ข้อ 7.11) + ป้าย `ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง` / `ตัวอย่าง` · ไม่มี Gate "ไม่มีภารกิจ" |
| คอนโซล · session guest หมด | timer → refresh → ไป `/login` พร้อม Notice หมดเวลา |
| คอนโซล · ROS ไม่เชื่อม | guest ไม่เห็น (ไม่ต่อ WS) · สมาชิกเหมือนเดิม |
| ประวัติ/รายละเอียดภารกิจ · guest | TrialGate (ไม่ยิง API) |
| เชื่อมหุ่น · guest กดรัน | `กำลังเปิดซิม…` 1.5 วิ → เดโม |
| เดโม · ไม่มีไฟล์คลิป | กล่อง `ยังไม่มีคลิป "รันซิมจนหุ่นเริ่มวิ่ง"` + คำอธิบาย |
| คลิประบบ · ยังไม่กด | รายการปุ่ม ไม่มี `<video>` ใน DOM |
| ทัวร์ · target หาย (เช่น สมาชิกไม่มีภารกิจ หน้าควบคุมเป็น Gate) | รอ ≤ 1 วินาที แล้วข้ามขั้นนั้น |
| ทัวร์ · ขั้นอยู่คนละหน้า | พาไปหน้านั้นเอง แล้วส่อง |
| ทัวร์ · จอ 360px | popover ติดขอบล่าง/บน เต็มความกว้าง ปุ่มไม่ล้นจอ |
| `POST /me/tour/done` ล้ม | ไม่แสดงอะไร |

## 9. ความปลอดภัย

- **หุ่น (critical)**: guest ไม่มีสิทธิ์ server ใดๆ (`ROLE_PERMISSIONS.trial = []`) และ `req.user` เป็น null → ทุก route ที่มี `requirePerm`/`requireLogin` ปฏิเสธก่อนถึง handler · runner/recorder/simReset ไม่ถูกเรียก · ไม่มี audit `sim.*` · WS ปฏิเสธเพราะไม่มี `sid`
- หน้าเว็บโหมด guest ไม่เรียก `/sim/*` เลย (มีเทส) แต่ **ความปลอดภัยอยู่ที่ server** (มีเทสยิง API ตรง)
- input: `POST /auth/trial`, `DELETE /auth/trial`, `POST /me/tour/done` ไม่อ่าน body · คุกกี้ `trial` ตรวจความยาว 20–128 ก่อน hash
- rate limit: สร้าง guest 5 ครั้ง/ชม./IP + เพดาน session พร้อมกัน 1000 · tour 20 ครั้ง/15 นาที/ผู้ใช้
- คุกกี้: HttpOnly, SameSite=Lax, Secure เมื่อ `cookieSecure`, Max-Age 7200 · token ไม่ลง log/audit/DOM · เก็บแค่ hash
- audit: ไม่เขียนสำหรับ trial/tour (เหตุผลข้อ 4.4, 4.7) · การ login/สมัครเขียน audit เดิมตามปกติ
- ข้อมูลส่วนบุคคล: ไม่เก็บ IP/UA ของ guest (rate limit เก็บ hash ของ IP ในหน่วยความจำเท่านั้น แบบเดิม)
- maintenance: สร้าง guest ไม่ได้

## 10. เกณฑ์ว่าเสร็จ

### backend (`cd backend && npm test` ผ่านทั้งหมด จาก baseline หลังทำ plan dashboard เสร็จ)
1. `test/trial.test.js` (ใหม่) · store: สร้าง/หา/เพิกถอน · หมดอายุที่ 2 ชม. ด้วยนาฬิกาปลอม · เต็ม `maxActive` → null · token รูปแบบผิด → null
2. `POST /auth/trial` → 201 + คุกกี้ `trial=…; …HttpOnly; SameSite=Lax; Max-Age=7200` · `GET /me` มี `trial.expires_at` · `daily_visits.trials` = 1 · ยิงซ้ำด้วยคุกกี้เดิม → 200 และ `trials` ยัง 1 · ครั้งที่ 6 จาก IP เดิม (ไม่มีคุกกี้) → 429 · ล็อกอินอยู่ → 409 · maintenance → 503 · `DELETE` → 204 แล้ว `/me.trial` = null
3. **`test/trial-robot-safety.test.js` (ใหม่, critical)** ด้วยคุกกี้ guest ยิงตรง: `POST /sim/build`, `/sim/start` (body ถูกต้อง), `/sim/reset` (`{ save: false }`), `/sim/stop`, `/sim/stop?wait=1`, `/sim/preview`, `GET /sim/state`, `/sim/worlds`, `/mission/current`, `POST /mission/save`, `/mission/discard`, `GET /missions`, `PUT /me/robot-prefs`, `POST /lessons/1/progress`, `PATCH /me`, `GET /telemetry/health`, `GET /admin/dashboard` → ทุกตัว 403 `TRIAL_NOT_ALLOWED` · fake runner ไม่ถูกเรียก build/start/stop · fake simReset ไม่ถูกเรียก · `audit_log` และ `missions` จำนวนแถวไม่เปลี่ยน · WS upgrade ด้วยคุกกี้ guest อย่างเดียว → 401 (ไม่ได้ 101)
4. ไม่มีคุกกี้เลย → endpoint เดิมยังได้ 401 `UNAUTHENTICATED` (ไม่ถูกเปลี่ยนเป็น TRIAL_NOT_ALLOWED)
5. คุกกี้ guest + สมัครด้วยอีเมลสำเร็จ → `daily_visits.trial_signups` = 1, response มี Set-Cookie ทั้ง `sid` และ `trial=; …Max-Age=0` · ไม่มีคุกกี้ guest → `trial_signups` = 0 · login สำเร็จด้วยคุกกี้ guest → `trial_signups` = 0 และ guest ถูกเพิกถอน · Google สร้างบัญชีใหม่ + คุกกี้ guest → `trial_signups` = 1 (ใช้ googleClient ปลอมใน `test/google.test.js`)
6. `POST /me/tour/done` → 200 `user.tour_done_at` เป็น ISO · เรียกซ้ำเวลาไม่เปลี่ยน · ไม่ล็อกอิน 401 · guest 403 `TRIAL_NOT_ALLOWED` · `GET /me` ของผู้ใช้ใหม่มี `tour_done_at: null`
7. `/admin/roles` คืน key `['guest', 'trial', 'member', 'admin', 'owner']` (แก้ assert ใน `test/admin.test.js`)
8. Postgres (ข้ามได้): ก่อน 007 `assertSchemaCurrent` reject `/migration 007/` · รัน 007 สองรอบได้ · ผู้ใช้เดิมได้ `tour_done_at` null
9. ไฟล์สำรองก่อน 007 กู้คืนได้ (`tour_done_at` = null)

### frontend (`npm run check` + `npm run test:e2e` ผ่าน · ไม่มี lint warning ใหม่)
1. `src/ui/Tour.test.jsx` · แสดงขั้น 1/N · ถัดไป/ย้อน · ข้ามขั้นที่ไม่มี target หลังรอ 1000 ms (fake timers) · target ที่โผล่ภายใน 1000 ms ถูกส่อง · `onStep` ถูกเรียกก่อนแต่ละขั้น · Esc → `onClose('skip')` · ขั้นสุดท้ายปุ่ม `เสร็จ` → `onClose('done')` · `→`/`←` ทำงาน · focus อยู่ใน dialog และคืน focus หลังปิด
2. `src/features/console/ConsoleTour.test.jsx` · สมาชิก `tour_done_at: null` → เห็นกล่องถาม · กด `ข้าม` → เรียก `POST /me/tour/done` · `tour_done_at` มีค่า → ไม่ถาม · guest → ใช้ `sessionStorage` ไม่เรียก API · ปุ่ม `ดูทัวร์อีกครั้ง` เริ่มทัวร์โดยไม่เรียก API · ขั้นที่ 8 พาไป `/console/control` · ไม่ถามอัตโนมัติเมื่ออยู่หน้าอื่นนอกจาก `/console/connect`
3. `src/pages/console/Connect.test.jsx` (ใหม่) · guest กดรัน → `api` ไม่ถูกเรียกเลย (รวม `/sim/worlds`) · หลัง 1500 ms (fake timers) ไปที่ `/console/demo` · ไม่มีปุ่ม `ดูคำสั่งที่จะรัน`
4. `src/pages/console/Demo.test.jsx` · มีคำว่า `เดโม · ไม่ได้รันซิมจริง` · video error → ข้อความ `ยังไม่มีคลิป` · ปิดรับสมัคร → ไม่มีปุ่ม `สมัครสมาชิก`
5a. `src/lib/trialSample.test.js` (ใหม่) · key ระดับบนตรงกับ `EMPTY_SNAPSHOT` + `logs` · `map` มี key ครบตาม `buildMap` (`version, frame, start, goal, goals, goal_count, all_goals_found, junctions, dead_ends, corners, open_stubs, paths, robots`) · หุ่น 3 ตัว · `sim.state === 'idle'`, `mission.phase === 'recording'` · log ทุกตัวมี `id, at, ns, level, msg` · เรียกสองครั้งด้วย `now` เดียวกันได้ผลเท่ากัน (ไม่มี random)
5b. `src/pages/console/Control.test.jsx` (ใหม่) · telemetry โหมด guest → มี `ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง`, หุ่น 3 การ์ด, log ตัวอย่าง · ไม่มี Gate ไม่มีภารกิจ · ปุ่ม `จบภารกิจ` disabled · `api` ไม่ถูกเรียก · `TelemetryProvider` โหมด guest ไม่สร้าง `WebSocket` (mock global)
5. `src/layouts/guards.test.jsx` · `RequireConsole`: guest ผ่าน · ไม่ล็อกอิน → `/login` · สมาชิกผ่าน
6. `src/lib/AuthProvider.test.jsx` · `startTrial` ตั้ง `trial` · หมดเวลา (fake timers) → refresh → `trialExpired`
7. `e2e/guest-trial.spec.js` (desktop + 360px, mock `/api`) · login → `ลองใช้แบบ guest` → คอนโซล → กล่องถามทัวร์ → `เริ่มสอน` → ถัดไปจนจบ 11 ขั้น (ขั้นที่ 8 URL เป็น `/console/control` และเห็นป้าย `ข้อมูลตัวอย่าง` + หุ่น 3 ตัวบนแผนที่ · popover อยู่ในจอที่ 360px) → กลับหน้าเชื่อมหุ่น → กดรัน → เห็น `กำลังเปิดซิม…` → หน้าเดโม · ตรวจว่าไม่มี request ไป `/api/v1/sim/` ตลอดทาง
8. ทุกสีใน CSS ใหม่มาจาก `var(--…)` (`grep -nE "#[0-9a-fA-F]{3,6}|rgba?\(" ` ในบล็อก CSS ใหม่ต้องว่าง)

### QA
- **`model: opus`** (แตะ auth, migration และความปลอดภัยของหุ่น) · ตรวจรอบเดียวหลัง builder ทุกตัวเสร็จ
- ยิงเองด้วย curl/เทสตรงอย่างน้อย `POST /sim/start` และ `POST /sim/stop` ด้วยคุกกี้ guest

## 11. เรื่องที่ต้องให้ผู้ใช้ตัดสิน

1. **guest ไม่ต่อ WebSocket และไม่ได้ `console.view`** (ข้อ 3.2) · เหตุผลหลัก: ซิมบนเซิร์ฟเวอร์มีชุดเดียว ถ้าต่อจะเห็นซิมสดของสมาชิกคนอื่น · ผลคือคอนโซลของ guest แสดงข้อมูลตัวอย่างแบบนิ่งแทนข้อมูลสด (ผู้ใช้อนุมัติแล้ว 13 ธ.ค. 2569)
   - ก. **ไม่ต่อ (แนะนำ, spec เขียนตามนี้)**
   - ข. ต่อ WS แบบอ่านอย่างเดียว: guest เห็นซิมที่สมาชิกรันอยู่จริง · ขัด decisions ข้อ 7 ต้องแก้ข้อนั้นก่อน
2. **session guest เก็บในหน่วยความจำ** (ข้อ 3.1) · restart backend = guest ทุกคนหลุด (ต้องกดใหม่) · ถ้ารับไม่ได้ต้องเพิ่มตาราง `trial_sessions` (migration เพิ่ม)
3. **ตำแหน่งปุ่ม guest** อยู่ที่ `/login` และ `/register` เท่านั้น · หน้าหลักรอรอบปรับ UI · ถ้าอยากได้ในหน้าหลักรอบนี้แจ้งได้ (ไม่เปลี่ยน contract)
4. **สมาชิกเดิมทุกคนจะเห็นคำถามทัวร์ 1 ครั้ง** หลัง deploy (แถวเดิม `tour_done_at` = null) · ถ้าไม่ต้องการ ให้ migration ตั้งค่าแถวเดิมเป็นเวลาปัจจุบัน
5. **guest อ่านบทเรียนเฉพาะที่เปิดสาธารณะ** (บทเรียน `audience = 'members'` ยังล็อก) · ถ้าต้องการให้ guest อ่านได้ทั้งหมดต้องแก้ `/lessons/:slug` ให้รู้จัก `req.trial`
6. ตัวเลข: อายุ 2 ชม. · 5 ครั้ง/ชม./IP · เพดาน 1000 · ดีเลย์ปุ่มรัน 1.5 วินาที · เปลี่ยนได้โดยไม่กระทบ contract

## 12. ความเสี่ยง

- **IP หลัง proxy**: `trust proxy = false` → ถ้า deploy หลัง reverse proxy ทุกคนจะมี IP เดียวกัน ทำให้ guest ทั้งเว็บสร้างได้แค่ 5 ครั้ง/ชม. (ปัญหาเดียวกับ rate limit ของ login ที่มีอยู่แล้ว) · ต้องตั้งค่า proxy ให้ถูกตอน deploy
- การเปลี่ยน `requirePerm`/`requireLogin` กระทบทุก route · เทสข้อ 10.4 กันไม่ให้คนไม่ล็อกอินได้รหัสใหม่ผิดๆ
- เปลี่ยน `res.set('Set-Cookie')` → `res.append` ใน login/signup ถ้าทำไม่ครบ คุกกี้ session อาจหาย · มีเทสข้อ 10.5 ตรวจทั้งสองคุกกี้
- ทัวร์คำนวณตำแหน่งจาก `getBoundingClientRect` · layout ที่ขยับหลังโหลด (Skeleton → ฟอร์ม) อาจทำให้กล่องส่องเพี้ยนชั่วครู่ · เริ่มถามหลังรายการสนามพร้อมแล้วเท่านั้น
- ข้อมูลตัวอย่างเขียนมือ ถ้า shape ของ snapshot จริงเปลี่ยนภายหลังอาจไม่ตรง · มีเทส 5a ตรวจ key ของ `map` กับรายการของ `buildMap` · ใครแก้ `buildMap` ต้องแก้ `trialSample.js` ด้วย
- ชื่อ "trial" ซ้ำคำกับ `trialLabel` (ทดลองครั้งที่ X) ในโค้ด frontend · แยกด้วยคำศัพท์ข้อ 0 · ไม่เปลี่ยนชื่อของเดิมในรอบนี้

## 13. ลำดับงาน
ดู spec dashboard ข้อ 13: ทำ plan dashboard (migration 006 + `daily_visits` + `bumpDailyVisit`) ก่อน แล้วจึงทำ plan นี้ (migration 007) · งาน UI ของ plan นี้เริ่มขนานได้ทันทีที่ contract อนุมัติ
