# API ของเซิร์ฟเวอร์เว็บ

REST + JSON · prefix `/api/v1` · auth ด้วย session cookie (HttpOnly, Secure, SameSite=Lax) + CSRF token สำหรับ POST/PATCH/DELETE
สิทธิ์ที่ต้องใช้อยู่ในคอลัมน์ `perm` (ดู roles-permissions.md) — **เช็กที่ server ทุกครั้ง** ไม่มีสิทธิ์ตอบ `403`

> API ของตัวเชื่อมเครื่อง (WebSocket บน localhost) อยู่ใน agent.md เซิร์ฟเวอร์ไม่เคยคุยกับตัวเชื่อมโดยตรง

## รูปแบบทั่วไป

- รายการ: `GET …?page=1&page_size=10|20|30|50&q=&sort=` → `{ "items": [...], "total": 128, "page": 1, "page_size": 10 }`
- ผิดพลาด: `{ "error": { "code": "VALIDATION", "message": "อีเมลไม่ถูกต้อง", "fields": { "email": "…" } } }`
- รหัสที่ใช้: 400 VALIDATION / INVALID_CODE / CODE_EXPIRED / CODE_ATTEMPTS_EXCEEDED / SIGNUP_TOKEN_INVALID · 401 UNAUTHENTICATED / BAD_CREDENTIALS · 403 FORBIDDEN / SUSPENDED / REGISTRATION_CLOSED / TRIAL_NOT_ALLOWED · 404 · 409 CONFLICT / LAST_OWNER / BUSY / NO_PASSWORD / EMAIL_TAKEN / NOT_RUNNING / NOT_ENDED / SAVING / NOTHING_TO_SAVE · 410 EMAIL_SIGNUP_REQUIRED · 422 WORLD_UNREADABLE · 423 LOCKED · 429 RATE_LIMITED / RESEND_TOO_SOON · 502 EMAIL_SEND_FAILED · 503 EMAIL_NOT_CONFIGURED / RESET_UNAVAILABLE
- ทุก endpoint ที่เปลี่ยนข้อมูลในหลังบ้าน → เขียน audit_log

## Auth

| method | path | perm | หมายเหตุ |
|---|---|---|---|
| POST | /auth/register | – | **ปิดแล้ว (ผู้ใช้ตัดสิน 2026-12-12)** · ทุกคำขอ → 410 `{ error: { code: 'EMAIL_SIGNUP_REQUIRED', message: 'สมัครด้วยรหัสยืนยันทางอีเมลที่หน้าสมัครสมาชิก' } }` ไม่ตรวจ body และไม่บอกว่าอีเมลซ้ำ · rate limit เดิมยังทำงาน |
| POST | /auth/signup/send-code | – | `{ email }` → 200 · ขั้น 1 ของการสมัครด้วยอีเมล (ดู "สมัครด้วยอีเมล" ด้านล่าง) |
| POST | /auth/signup/verify-code | – | `{ email, code }` → 200 `{ signup_token, expires_at }` |
| POST | /auth/signup/complete | – | `{ signup_token, password }` → 201 `{ user, permissions }` + session |
| POST | /auth/login | – | `{ email, password }` → 200 `{ user, permissions }` · ผิด → 401 `BAD_CREDENTIALS` (รวมบัญชีที่ไม่มีรหัสผ่าน) · ถูกระงับ → 403 `{ code: "SUSPENDED", kind, reason, message_to_user, until, message }` · 429 `RATE_LIMITED` |
| GET | /auth/google/start | – | เริ่มเข้าสู่ระบบ/สมัครด้วย Google · ตอบ 302 เสมอ (ดู "บัญชีและ Google") |
| GET | /auth/google/callback | – | Google ส่งกลับมาที่นี่ · ตอบ 302 เสมอ |
| POST | /auth/2fa | – | `{ code }` หลัง login สำหรับผู้ดูแล |
| POST | /auth/logout | login | |
| POST | /auth/trial | – | **ใหม่ 2026-12-13** · สร้าง session guest 2 ชม. → 201 `{ user: null, permissions: [], trial: { expires_at } }` + คุกกี้ `trial` (ดู "ลองใช้แบบ guest และทัวร์คอนโซล") |
| DELETE | /auth/trial | – | **ใหม่ 2026-12-13** · ออกจากโหมด guest → 204 |
| POST | /auth/forgot | – | ตอบ 200 ข้อความเดียวกันเสมอ · จำกัด 5 ครั้ง/ชม./IP |
| POST | /auth/reset | – | `{ token, password }` · token 30 นาที ใช้ครั้งเดียว · สำเร็จ = revoke ทุก session |
| GET | /me | – | `{ user, permissions, trial }` (user = null สำหรับผู้เยี่ยมชมและ guest) · user มี `has_password`, `tour_done_at` · `trial` = `{ expires_at }` \| null |

## โปรไฟล์

| method | path | perm |
|---|---|---|
| PATCH | /me | login — `{ display_name }` เท่านั้น (ภาษายังไม่ทำ) · ดู "สมัครด้วยอีเมล" |
| POST | /me/password | login — `{ current, next }` · next 8–1024 ตัว · บัญชีที่ไม่มีรหัสผ่าน → 409 `NO_PASSWORD` |
| POST | /me/2fa/setup · /me/2fa/enable · /me/2fa/disable | login (ผู้ดูแลปิดไม่ได้ถ้าบังคับ) |
| GET · DELETE | /me/sessions · /me/sessions/:id | login |
| GET · POST · DELETE | /me/machines · /me/machines/:id | login — บันทึก/ยกเลิกเครื่องที่จับคู่ |
| GET · PUT | /me/robot-prefs | history.own |
| POST | /me/tour/done | login — **ใหม่ 2026-12-13** · บันทึกว่าเห็นทัวร์คอนโซลแล้ว → 200 `{ user, permissions }` |
| GET · PUT | /me/notifications | login |
| POST | /me/export | login — ส่งลิงก์ไฟล์ข้อมูลทางอีเมล |
| DELETE | /me | login + password — soft delete 30 วัน |

## ภารกิจ

| method | path | perm | หมายเหตุ |
|---|---|---|---|
| POST | /missions | console.use | สร้างจากผลที่ตัวเชื่อม export · body = meta + `upload_urls` ที่ขอไว้ |
| POST | /missions/upload-url | console.use | ขอ presigned URL สำหรับ log.ndjson / map.json / export.zip |
| GET | /missions?mine=1&result=&world=&q=&sort=new\|old | history.own | ประวัติของตัวเอง (pager) |
| GET | /missions/:id | เจ้าของ หรือ data.view | |
| GET | /missions/:id/log?robot=&page= | เจ้าของ หรือ data.view | |
| GET | /missions/:id/map | เจ้าของ หรือ data.view | |
| PATCH | /missions/:id | เจ้าของ | ตั้งชื่อแผนที่ |
| DELETE | /missions/:id | เจ้าของ หรือ data.delete | |
| GET | /reference-maps | history.own | แผนที่ที่ใช้ซ้ำได้ |
| POST | /reference-maps | history.own | upload .json / .sdf (แปลงเป็น map.json ที่ server) |

## เนื้อหาสาธารณะ

| method | path | perm |
|---|---|---|
| GET | /lessons · /lessons/:slug | – (ร่างต้อง content.edit) |
| POST · DELETE | /lessons/:id/progress | login |
| GET | /announcements/active | – (กรองตาม audience) |
| GET | /site | – ชื่อเว็บ ติดต่อ การสมัคร (`open`\|`closed`) โหมดปิดปรับปรุง `google_login` และ `email_signup` |
| GET | /search?q= | – |
| POST | /contact | – (captcha, rate limit) |
| POST | /consent | – บันทึกความยินยอมคุกกี้ |
| GET | /agent/latest | – เวอร์ชันล่าสุด + ขั้นต่ำ + คำสั่งติดตั้ง |

## หลังบ้าน (`/admin/...`)

| method | path | perm |
|---|---|---|
| GET | /admin/dashboard?range=7d\|30d\|all | dash.view — **contract ใหม่ 2026-12-13** ดู "Dashboard เจ้าของระบบ" + **แก้ shape ใน "Dashboard รอบ 2"** |
| GET | /admin/dashboard/export.csv?range=7d\|30d\|all | dash.view — **ใหม่ 2026-12-13** · รอบ 2 เพิ่มส่วนลำดับการใช้ซิม |
| GET | /admin/dashboard/visits?unit=day\|month\|year&at= | dash.view — **ใหม่ รอบ 2** กราฟคนเข้าเจาะลง |
| GET | /admin/dashboard/visits/export.csv?unit=&at= | dash.view — **ใหม่ รอบ 2** |
| GET | /admin/sim-usage?range=&filter=&q=&page=&page_size= | data.view — **ใหม่ รอบ 2** การใช้ซิมรายคน (pager) |
| GET | /admin/system | dash.view — เพิ่ม `health` (2026-12-13) |
| GET | /admin/users?role=&status=&q=&page= | users.view |
| PATCH | /admin/users/:id | users.edit (สมาชิก) / users.admins (ผู้ดูแล) |
| POST | /admin/users/:id/suspend | users.edit / users.admins — `{ kind, reason_code, until, message, note, notify, force_logout }` |
| POST | /admin/users/:id/unsuspend | users.edit — `{ reason }` (บังคับ) |
| POST | /admin/users/:id/role | users.role — `{ role, is_owner }` · ถอด owner คนสุดท้าย = 409 LAST_OWNER |
| POST | /admin/users/:id/reset-password · /logout-all · /verify-email | users.edit |
| DELETE | /admin/users/:id | users.edit / users.admins — `{ confirm_name }` |
| POST | /admin/users/bulk | users.edit — `{ ids, action: verify\|logout\|suspend }` (ข้ามผู้ดูแลถ้าไม่ใช่เจ้าของ) |
| POST | /admin/invites | users.edit (role ≠ member ต้อง users.role) |
| GET · POST · PATCH · DELETE | /admin/lessons… | content.edit / content.delete |
| GET · POST · PATCH · DELETE | /admin/announcements… | announce.edit |
| GET | /admin/missions?user=&result=&page= | data.view |
| POST | /admin/missions/export | data.delete |
| GET · PATCH | /admin/settings | settings.edit — PATCH `registration` รับแค่ `open` \| `closed` |
| GET · PATCH | /admin/security | security.edit (GET: audit.view) |
| GET | /admin/backups | backup.run |
| POST | /admin/backups | backup.run — สำรองทันที |
| POST | /admin/backups/:id/test-restore | backup.run |
| POST | /admin/backups/:id/restore | backup.restore — `{ confirm: "กู้คืน" }` · สำรองปัจจุบันก่อนอัตโนมัติ |
| GET | /admin/audit?actor=&action=&group=&from=&to=&q=&page= | audit.view — รอบ 2 เพิ่ม `group` และฟิลด์ `label`, `group` ใน items |
| GET | /admin/audit/export.csv | audit.view — รอบ 2 รับ `group` · header เพิ่ม `label` · จบบรรทัด `\r\n` |
| GET | /admin/agent | settings.edit |
| PATCH | /admin/agent | agent.release — min_version, install command |
| POST | /admin/agent/releases | agent.release |
| GET | /admin/roles | users.view — ตารางสิทธิ์ (อ่านอย่างเดียว กำหนดในโค้ด) |

## โหมดปิดปรับปรุง

เปิดอยู่ → ทุก endpoint ยกเว้น `/auth/*`, `/site` ตอบ `503 MAINTENANCE` สำหรับคนที่ไม่ใช่ผู้ดูแล

## ข้อมูลเป้าหมายและเส้นทางของภารกิจ

ต้องล็อกอิน ใช้ session cookie เดิมของเว็บ
ข้อมูลต่อไปนี้อ่านได้เฉพาะเจ้าของภารกิจหรือผู้ดูแลที่มีสิทธิ์ดูข้อมูล

- GET /api/v1/mission/current — analysis ของภารกิจที่กำลังบันทึกใน RAM
- GET /api/v1/missions/:id — รายละเอียดเดิมพร้อม analysis
- GET /api/v1/missions/:id/goals — { items } ของเป้าหมายที่บันทึกไว้
- GET /api/v1/missions/:id/routes — { items, runs } ของเส้นทางและผลวิ่ง
- GET /api/v1/missions/:id/route-comparison — { groups, incomparable_runs }

analysis มี expected_goal_count, current_phase, exploration_completed_at,
all_goals_found_at, goals, routes, runs และ phases
เมื่อ POST /api/v1/mission/save หลังจบรอบ จะบันทึกข้อมูลนี้พร้อมภารกิจใน transaction เดียว

groups เปรียบเทียบเฉพาะ runs ที่ result = reached และมีจุดเริ่ม node/x/y,
goal_id, clock_type และ measurement_source ตรงกัน
แต่ละ route มี successful_runs, avg_elapsed_s, best_elapsed_s,
avg_elapsed_speed_mps และ avg_moving_speed_mps
ระยะทางหรือเวลาที่ไม่ทราบเป็น null และไม่ถูกนำไปเฉลี่ยความเร็ว
รายการที่ระบุจุดเริ่มหรือเป้าหมายไม่ได้จะอยู่ใน incomparable_runs

ตัวบันทึกปัจจุบันใช้ clock_type=wall และ measurement_source=backend_observed
เวลาเริ่ม/จบคือเวลาที่ backend สังเกตข้อความ ไม่ใช่เวลาจำลองจาก /clock
moving_s และ waiting_s เป็น null จนมีแหล่งข้อมูลที่วัดได้จริง
estimated_duration_s เป็น null เมื่อ planner ไม่ส่งมา
exploration_completed_at ตั้งได้เมื่อ ROS ส่ง exploration_complete=true
การพบเป้าหมายครบไม่ทำให้ถือว่าสำรวจทางเดินครบโดยอัตโนมัติ

## บัญชีและ Google (2026-12-12)

spec: `docs/superpowers/specs/2026-12-12-auth-google-redesign-design.md` · plan: `docs/superpowers/plans/2026-12-12-auth-google-redesign.md`
ส่วนนี้คือ contract ที่ backend และ frontend ต้องยึดตรงกัน ถ้าขัดกับตารางด้านบน ให้ยึดส่วนนี้

### user object (ใน `/me`, `/auth/login`, `/auth/signup/complete`)

```json
{
  "user": {
    "id": "0b6c1d8e-3f7a-4a51-9a0e-6f1f2b9c4d11",
    "email": "nok@example.com",
    "display_name": "นก",
    "role": "member",
    "is_owner": false,
    "status": "active",
    "avatar_color": "#1B9BD1",
    "created_at": "2026-12-12T08:15:00.000Z",
    "last_seen_at": "2026-12-12T08:15:00.000Z",
    "has_password": true
  },
  "permissions": ["console.view", "console.use", "history.own"]
}
```

- `has_password`: `true` เมื่อบัญชีมี `password_hash` · บัญชีที่สมัครผ่าน Google เป็น `false`
- **ห้ามส่ง** `google_sub` และ `password_hash` ออกทาง API ใดๆ
- รายการผู้ใช้ในหลังบ้าน (`/admin/users`) ใช้ `publicUser` ตัวเดียวกัน จึงมี `has_password` ด้วย
- audit เก็บ before/after ผ่าน `scrub()` ซึ่งตัด key ที่มีคำว่า `pass` ทิ้ง ดังนั้น `has_password` จะไม่อยู่ใน audit (ตั้งใจ)

### รหัสผ่าน

- ยาว **8–1024** ตัว (`MIN_PASSWORD_LENGTH = 8`) ใช้กับ `/auth/signup/complete`, `/me/password` และ `npm run create-owner`
- ข้อความ error: `fields.password = "รหัสผ่านต้องยาวอย่างน้อย 8 ตัว"` · `fields.next = "ต้องยาวอย่างน้อย 8 ตัว"`
- API รับ `password` ค่าเดียว ช่อง "ยืนยันรหัสผ่าน" ตรวจในหน้าเว็บเท่านั้น

### POST /auth/register

**ปิดแล้ว (ผู้ใช้ตัดสิน 2026-12-12)** · ทุกคำขอ → 410 `EMAIL_SIGNUP_REQUIRED` (ดูตาราง Auth ด้านบน) · สมัครใหม่ใช้ `/auth/signup/*` เท่านั้น

### POST /auth/login (บัญชีไม่มีรหัสผ่าน)

- บัญชีที่ `password_hash` เป็น null → 401 `BAD_CREDENTIALS` "อีเมลหรือรหัสผ่านไม่ถูกต้อง" เหมือนรหัสผิดทุกประการ
- server ต้องเรียก `verifyPassword` กับ dummy hash ให้ใช้เวลาเท่ากัน และ **ต้องถือว่าไม่ผ่านเสมอ** ไม่ว่าผลเทียบ dummy จะเป็นอะไร
- audit `auth.failed` เหมือนรหัสผิด

### POST /me/password (บัญชีไม่มีรหัสผ่าน)

- `has_password = false` → **409** `{ "error": { "code": "NO_PASSWORD", "message": "บัญชีนี้เข้าสู่ระบบด้วย Google จึงยังไม่มีรหัสผ่านให้เปลี่ยน" } }`
- ตรวจก่อนเทียบรหัสผ่านปัจจุบัน · ไม่แก้ข้อมูล · ไม่เขียน audit

### GET /site

```json
{
  "title": "mBot2 Maze Ops",
  "tagline": "ฝูงหุ่น mBot2 สำรวจเขาวงกตเป็นทีม",
  "registration": "open",
  "maintenance": false,
  "description": "ศูนย์ควบคุมและห้องเรียนของโปรเจกต์ฝูงหุ่น mBot2 สำรวจเขาวงกต",
  "noindex": true,
  "contact_email": "team@mbot2.local",
  "contact_line": "",
  "contact_phone": "",
  "contact_github": "",
  "google_login": true
}
```
- `registration`: `"open"` หรือ `"closed"` เท่านั้น · ถ้าค่าที่เก็บไว้เป็น `invite` (ยังไม่ migrate) `/site` ตอบ `"closed"`
- `google_login`: `true` เมื่อ backend มีทั้ง `GOOGLE_CLIENT_ID` และ `GOOGLE_CLIENT_SECRET` · ไม่ใช่ค่าใน `site_settings` แก้ผ่านหลังบ้านไม่ได้
- หน้าเว็บซ่อนปุ่ม Google เมื่อ `google_login !== true` (รวมตอนที่ `/site` ยังโหลดไม่เสร็จ)

### PATCH /admin/settings (registration)

- `registration` รับแค่ `"open"` หรือ `"closed"` · ค่าอื่น (รวม `"invite"`) → 400 `VALIDATION` `fields.registration = "ค่าไม่ถูกต้อง"`
- `GET /admin/settings` ตอบค่าที่เก็บจริง (อาจเป็น `invite` ถ้ายังไม่ migrate) หน้าตั้งค่าแสดงแค่ เปิด / ปิด
- ค่าเริ่มต้นเมื่อไม่มีแถวใน `site_settings` คือ `"open"`
- เขียน audit `settings.update` เหมือนเดิม

### GET /auth/google/start

เบราว์เซอร์เปิดเป็นลิงก์ธรรมดา (`<a href>`) ไม่ใช้ `fetch` · perm: – · อยู่ใน `/auth/*` จึงผ่านโหมดปิดปรับปรุงได้

| query | ชนิด | หมายเหตุ |
|---|---|---|
| `next` | string? | ปลายทางหลังสำเร็จ ผ่าน `safeNextPath` (ด้านล่าง) ไม่ผ่าน = ค่าเริ่มต้น |
| `entry` | `login` \| `admin` | หน้าที่กดปุ่ม ค่าอื่นหรือไม่ส่ง = `login` |

ตัวอย่าง: `/api/v1/auth/google/start?next=%2Fconsole%2Fhistory&entry=login`

ผลลัพธ์ (302 ทุกกรณี)
- ตั้งค่า Google ไม่ครบ → `Location: /login?error=GOOGLE_NOT_CONFIGURED` (หรือ `/admin/login?...` ถ้า entry=admin) และไม่ตั้ง cookie
- เกิน rate limit → `Location: /login?error=RATE_LIMITED` (หรือ `/admin/login?...`)
- ปกติ → ตั้ง cookie `g_oauth` แล้ว `Location: https://accounts.google.com/o/oauth2/v2/auth?…` ที่มี query
  - `client_id`, `redirect_uri` (= `GOOGLE_REDIRECT_URI`), `response_type=code`, `scope=openid email profile`
  - `state`, `nonce`, `code_challenge`, `code_challenge_method=S256`, `prompt=select_account`

**cookie `g_oauth`**
```
Set-Cookie: g_oauth=<base64url(JSON)>; Path=/api/v1/auth/google; HttpOnly; SameSite=Lax; Max-Age=600[; Secure เมื่อ MBOT2_COOKIE_SECURE=true]
```
ค่าใน JSON: `{ "state", "nonce", "verifier", "next", "entry", "iat" }`
- `state`, `nonce`, `verifier` สุ่มจาก `node:crypto` `randomBytes(32).toString('base64url')`
- `code_challenge = base64url(sha256(verifier))`
- `iat` = เวลาเป็นมิลลิวินาที (`Date.now()`) callback ปฏิเสธถ้าเก่ากว่า 10 นาที
- `next` เก็บหลังผ่าน `safeNextPath` แล้ว และ callback ต้องผ่าน `safeNextPath` ซ้ำอีกครั้ง เพราะ cookie อาจถูกแก้
- ไม่ต้องเซ็น cookie เพราะทุกค่าที่สำคัญถูกตรวจซ้ำที่ callback (state เทียบกับ query, next ผ่าน allowlist, nonce เทียบกับ id_token)

### GET /auth/google/callback

Google redirect มาที่นี่ (dev: `http://127.0.0.1:5173/api/v1/auth/google/callback` ผ่าน Vite proxy) · perm: –

| query | หมายเหตุ |
|---|---|
| `code` | authorization code (ใช้ครั้งเดียว ห้ามเก็บหรือ log) |
| `state` | ต้องเท่ากับ `state` ใน cookie `g_oauth` (เทียบแบบ constant-time) |
| `error` | Google ส่งมาเมื่อผู้ใช้ยกเลิกหรือมีปัญหา |

**ข้อยกเว้นของ origin policy:** คำขอนี้มาจากการ redirect ของ Google จึงมี `Sec-Fetch-Site: cross-site`
ซึ่ง `middleware/origin.js` ปัจจุบันตอบ 403 `ORIGIN_DENIED`
ต้องยกเว้นให้ **เฉพาะ** `GET /api/v1/auth/google/callback` เท่านั้น path อื่นคงเดิม

ทุกกรณีตอบ 302 และล้าง cookie `g_oauth` (`Max-Age=0`, Path เดิม) · ไม่ตอบ JSON
ปลายทางเมื่อผิดพลาด: `/login?error=<CODE>` หรือ `/admin/login?error=<CODE>` เมื่อ `entry=admin` ใน cookie
ถ้าไม่มี cookie หรืออ่าน cookie ไม่ได้ ให้ใช้ `/login`

ลำดับการตรวจ (หยุดที่ข้อแรกที่ไม่ผ่าน)

| # | เงื่อนไข | ผล |
|---|---|---|
| 1 | เกิน rate limit | `RATE_LIMITED` |
| 2 | Google ไม่ได้ตั้งค่า | `GOOGLE_NOT_CONFIGURED` |
| 3 | query `error=access_denied` | `GOOGLE_CANCELLED` |
| 4 | query `error` ค่าอื่น, ไม่มี cookie, cookie อ่านไม่ได้, เกิน 10 นาที, ไม่มี `code`, `state` ไม่ตรง | `GOOGLE_FAILED` |
| 5 | แลก code ไม่สำเร็จ (HTTP ≠ 200, timeout 10 วินาที, ไม่มี `id_token`) | `GOOGLE_FAILED` |
| 6 | id_token: `iss` ไม่ใช่ `https://accounts.google.com` หรือ `accounts.google.com` · `aud` ไม่ตรง client id · `exp` ≤ ตอนนี้ · `nonce` ไม่ตรง · ไม่มี `sub` หรือ `email` | `GOOGLE_FAILED` |
| 7 | `email_verified !== true` (ต้องเป็น boolean `true`) | `GOOGLE_EMAIL_UNVERIFIED` |
| 8 | ใช้กฎของบัญชีด้านล่าง | ตามตาราง |
| 9 | error อื่นที่ไม่คาดคิด (เช่น unique ชนจากการแข่งกัน) | `GOOGLE_FAILED` (log แค่ `error.code` หรือ `error.name`) |

**กฎของบัญชี** (ค้นหาโดย **รวม** แถว `status = 'deleted'` ด้วย)

| ลำดับ | เจอ | สถานะบัญชี | ผล |
|---|---|---|---|
| a | `google_sub = sub` | deleted | `ACCOUNT_DELETED` |
| a | `google_sub = sub` | suspended / banned (หลัง `refreshStatus`) | `SUSPENDED` |
| a | `google_sub = sub` | active | เข้าสู่ระบบ |
| b | อีเมลตรง (ไม่สนตัวพิมพ์) | deleted | `ACCOUNT_DELETED` |
| b | อีเมลตรง และ `google_sub` เป็นค่าอื่นอยู่แล้ว | ใดๆ ยกเว้น deleted | `GOOGLE_ACCOUNT_MISMATCH` ห้ามเขียนทับ |
| b | อีเมลตรง และ `google_sub` เป็น null | suspended / banned | `SUSPENDED` ไม่ผูก |
| b1 | อีเมลตรง, `google_sub` เป็น null, `email_verified_at` **ไม่ว่าง** | active | ผูก `google_sub` **เก็บ `password_hash` และ session เดิมไว้** แล้วเข้าสู่ระบบ · audit `auth.google_link` (แบบเก็บรหัสผ่าน) · *(รอบ 2: สมัครด้วยอีเมล)* |
| b2 | อีเมลตรง, `google_sub` เป็น null, `email_verified_at` **ว่าง** (บัญชีเก่า) | active | ผูก `google_sub` **ลบ `password_hash` (ตั้งเป็น NULL), ตั้ง `email_verified_at` = ตอนนี้ และ revoke ทุก session ของบัญชีนั้น** แล้วเข้าสู่ระบบ · audit `auth.google_link` (แบบลบรหัสผ่าน) |
| c | ไม่เจอ | registration ≠ `open` | `REGISTRATION_CLOSED` |
| c | ไม่เจอ | registration = `open` | สร้างบัญชีใหม่แล้วเข้าสู่ระบบ · audit `user.register` |

- b2 ผูกบัญชีด้วย `UPDATE users SET google_sub = ?, password_hash = NULL, email_verified_at = ? WHERE id = ? AND google_sub IS NULL AND email_verified_at IS NULL` ถ้า `changes !== 1` → `GOOGLE_ACCOUNT_MISMATCH` แล้ว `revokeUserSessions` ก่อนสร้าง session ใหม่ (ทั้งหมดใน transaction เดียว)
- b1 ผูกบัญชีด้วย `UPDATE users SET google_sub = ? WHERE id = ? AND google_sub IS NULL AND email_verified_at IS NOT NULL` ถ้า `changes !== 1` → `GOOGLE_ACCOUNT_MISMATCH` · ไม่ revoke session
- เหตุผล (2026-12-12, ผู้ใช้อนุมัติ): ปิด pre-account hijacking เพราะการสมัครด้วยรหัสผ่านแบบเดิมไม่ยืนยันอีเมล พฤติกรรมเดียวกับ Firebase Auth · รอบ 2 (สมัครด้วยอีเมล) ผ่อนเป็น b1 สำหรับบัญชีที่ยืนยันอีเมลแล้ว
- บัญชีใหม่: `role = member`, `is_owner = 0`, `status = active`, `password_hash = NULL`, `google_sub = sub`, `email = claim.email.trim()`, `email_verified_at = ตอนนี้`, `needs_display_name = 1` (รอบ 2)
  - `display_name` = `toDisplayName(claim.name)` ถ้าได้ค่าว่างใช้ `emailLocalPart(email)` (ดู "สมัครด้วยอีเมล")
- เข้าสู่ระบบสำเร็จ: revoke session เดิมใน cookie (ถ้ามี) → `createSession` → `Set-Cookie: sid=…` (รูปแบบเดิม) และล้าง `g_oauth` ใน response เดียวกัน (ใช้ `res.append('Set-Cookie', …)` สองครั้ง)
- ปลายทางเมื่อสำเร็จ
  - entry = `login` → `safeNextPath(cookie.next, false)`
  - entry = `admin` และผู้ใช้มีสิทธิ์ `admin.access` → `safeNextPath(cookie.next, true)`
  - entry = `admin` แต่ผู้ใช้ไม่มีสิทธิ์ → `/admin/login` (หน้าเว็บจะแสดง "บัญชีนี้ไม่มีสิทธิ์เข้าหลังบ้าน" เพราะมี user แล้ว)
- **ห้าม** มี `code`, token, client secret, `id_token` หรือ `sub` ใน URL ปลายทาง, response body, log หรือ audit

**audit**

| action | actor / target | summary | เมื่อ |
|---|---|---|---|
| `user.register` | ผู้ใช้ใหม่ / user | `สมัครสมาชิก <display_name> (Google)` | สร้างบัญชีผ่าน Google |
| `auth.google_link` | ผู้ใช้ / user | `ผูกบัญชี Google เข้ากับบัญชีเดิม (ลบรหัสผ่านเดิมและออกจากระบบทุกเครื่อง)` | กฎ b2 |
| `auth.google_link` | ผู้ใช้ / user | `ผูกบัญชี Google เข้ากับบัญชีเดิม (อีเมลยืนยันแล้ว เก็บรหัสผ่านไว้)` | กฎ b1 (รอบ 2) |

ไม่เขียน audit เมื่อเข้าสู่ระบบด้วย Google สำเร็จตามปกติ (เหมือนล็อกอินด้วยรหัสผ่าน) และไม่เขียน `auth.failed` สำหรับความผิดพลาดของ Google

**rate limit** (ต่อ IP, 15 นาที, ใช้ตัวนับของ `createAuthRateLimit` ใน auth router)
- `google-start-ip`: 30 ครั้ง
- `google-callback-ip`: 30 ครั้ง

### รหัสใน `?error=` และข้อความที่หน้าเว็บแสดง

หน้า `/login` และ `/admin/login` อ่าน `?error=` แล้วแสดงในกล่องแจ้งด้านบนฟอร์ม
แสดงแล้วให้ลบ `error` ออกจาก URL (`replace`) · รหัสที่ไม่รู้จักให้ใช้ข้อความของ `GOOGLE_FAILED` · ห้ามแสดงค่าจาก URL ตรงๆ

| code | ข้อความ |
|---|---|
| `GOOGLE_CANCELLED` | ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว |
| `GOOGLE_FAILED` | เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง |
| `GOOGLE_EMAIL_UNVERIFIED` | อีเมลของบัญชี Google นี้ยังไม่ได้ยืนยัน ยืนยันอีเมลกับ Google ก่อนแล้วลองใหม่ |
| `GOOGLE_ACCOUNT_MISMATCH` | อีเมลนี้ผูกกับบัญชี Google อื่นแล้ว |
| `ACCOUNT_DELETED` | บัญชีนี้ถูกลบแล้ว ติดต่อผู้ดูแล |
| `REGISTRATION_CLOSED` | ตอนนี้ปิดรับสมัครสมาชิก บัญชี Google นี้ยังไม่มีบัญชีในเว็บ |
| `SUSPENDED` | บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล |
| `GOOGLE_NOT_CONFIGURED` | เว็บนี้ยังไม่ได้ตั้งค่าการเข้าสู่ระบบด้วย Google |
| `RATE_LIMITED` | ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่ |

### safeNextPath (ของกลาง backend + frontend)

`safeNextPath(next, admin) → string` อยู่ที่ `backend/src/auth/nextPath.js` และ `frontend/src/lib/nextPath.js` (โค้ดแยกกัน พฤติกรรมเดียวกัน)
- คืน `next` เมื่อผ่านทุกข้อ ไม่อย่างนั้นคืน `/admin` (admin = true) หรือ `/console`
  1. เป็น string ยาว 1–512 ตัว
  2. ตรง `^/(?:console|admin|account)(?:[/?#]|$)` (ตัวพิมพ์เล็กเท่านั้น)
  3. ไม่ตรง `^/admin/login(?:[/?#]|$)`
  4. ไม่มี `\`, ไม่มี `//` (ที่ไหนก็ได้), ไม่มี segment `..` (`/../` หรือลงท้าย `/..`)
  5. ไม่มีอักขระควบคุมหรือช่องว่าง (`[\u0000- \u007f]`)
- ชุดกรณีเดียวที่ทั้งสองฝั่งต้องผ่าน: `docs/contracts/next-path-cases.json` (เทสต้องอ่านไฟล์นี้ ห้ามคัดลอกกรณีไปไว้ในเทส)
- หน้าเว็บใช้ `safeNextPath(location.state?.from, admin)` ทั้งตอนพาไปหลังล็อกอินด้วยรหัสผ่าน และตอนสร้างลิงก์ปุ่ม Google

### ปุ่ม Google ในหน้าเว็บ

```html
<a href="/api/v1/auth/google/start?next=%2Fconsole&entry=login">เข้าสู่ระบบด้วย Google</a>
```
- สร้าง query ด้วย `URLSearchParams` · `entry=admin` เมื่ออยู่ที่ `/admin/login`
- หน้าสมัครใช้ `next=/console&entry=login` · ข้อความปุ่ม: ล็อกอิน "เข้าสู่ระบบด้วย Google" / สมัคร "สมัครด้วย Google"

## สมัครด้วยอีเมล + ตั้งชื่อที่แสดง (2026-12-12 รอบ 2)

spec: `docs/superpowers/specs/2026-12-12-signup-email-otp-design.md` · plan: `docs/superpowers/plans/2026-12-12-signup-email-otp.md`
ส่วนนี้คือ contract ที่ backend และ frontend ต้องยึดตรงกัน ถ้าขัดกับส่วนก่อนหน้า ให้ยึดส่วนนี้
`POST /auth/verify-email { token }` ในตาราง Auth เดิม (ไม่เคยทำ) ถูกแทนด้วย flow นี้

### user object (เพิ่ม 2 ฟิลด์)

```json
{
  "user": {
    "id": "0b6c1d8e-3f7a-4a51-9a0e-6f1f2b9c4d11",
    "email": "nok@example.com",
    "display_name": "nok",
    "role": "member",
    "is_owner": false,
    "status": "active",
    "avatar_color": "#1B9BD1",
    "created_at": "2026-12-12T08:15:00.000Z",
    "last_seen_at": "2026-12-12T08:15:00.000Z",
    "has_password": true,
    "email_verified": true,
    "needs_display_name": true
  },
  "permissions": ["console.view", "console.use", "history.own"]
}
```
- `email_verified`: `email_verified_at != null` · ห้ามส่งค่าเวลาออกไป (ไม่จำเป็น)
- `needs_display_name`: `needs_display_name === 1` · `true` = หน้าเว็บต้องพาไป `/welcome` ก่อนเข้าหน้าสมาชิก
- ใช้ `publicUser` ตัวเดียวกันทุกที่ (`/me`, login, complete, `PATCH /me`, `/admin/users`)

### GET /site (เพิ่ม 1 ฟิลด์)

- `email_signup`: `true` เมื่อ backend มีทั้ง `GMAIL_USER` และ `GMAIL_APP_PASSWORD` (= `createApp` ได้ `mailer` ที่ไม่ใช่ null) · ไม่ใช่ค่าใน `site_settings`
- ตัวอย่าง: `{ …, "registration": "open", "google_login": true, "email_signup": true }`

### POST /auth/signup/send-code

perm: – · ขั้น ก และใช้ขอรหัสใหม่ (resend) ด้วย

request
```json
{ "email": "Nok@Example.com" }
```
200 (body เดียวกันเสมอ ไม่ว่าอีเมลนี้มีบัญชีหรือไม่)
```json
{ "email": "nok@example.com", "expires_in_s": 600, "resend_after_s": 60 }
```
- `email` ในคำตอบ = อีเมลหลัง `trim().toLowerCase()` (หน้าเว็บใช้ค่านี้ในขั้นต่อไป)

ลำดับการตรวจ (หยุดที่ข้อแรกที่ไม่ผ่าน)

| # | เงื่อนไข | ผล |
|---|---|---|
| 1 | rate limit `signup-send-ip` 10/ชม., `signup-send-email` 5/ชม. (key = อีเมลตัวเล็ก, ถ้าไม่ใช่ string ใช้ `''`), `signup-send-all` 300/24 ชม. | 429 `RATE_LIMITED` + `Retry-After` |
| 2 | registration ≠ `open` | 403 `REGISTRATION_CLOSED` "ตอนนี้ปิดรับสมัครสมาชิก" |
| 3 | ไม่มี mailer | 503 `EMAIL_NOT_CONFIGURED` "เว็บนี้ยังไม่ได้ตั้งค่าการส่งอีเมล สมัครด้วย Google หรือติดต่อผู้ดูแล" |
| 4 | `email` ไม่ใช่ string, ยาว > 254 หรือไม่ผ่าน `EMAIL_RE` (หลัง trim) | 400 `VALIDATION` `fields.email = "อีเมลไม่ถูกต้อง"` |
| 5 | มีแถว `email_signups` ของอีเมลนี้ และ `now - sent_at < 60 วินาที` | 429 `RESEND_TOO_SOON` "ขอรหัสใหม่ได้อีกครั้งใน N วินาที" + `Retry-After: N` + `retry_after_s: N` ใน error |
| 6 | หาบัญชีด้วย `findUserByEmailAnyStatus` | เจอ → แบบ "มีบัญชีแล้ว" · ไม่เจอ → แบบ "รหัสยืนยัน" |
| 7 | upsert แถว (รหัสใหม่, `attempts = 0`, `verified_at`/`token_hash`/`token_expires_at` = null, `sent_at` = ตอนนี้, `expires_at` = +10 นาที) | แบบ "มีบัญชีแล้ว" ใช้รหัสสุ่มที่ไม่ส่ง |
| 8 | ส่งอีเมล ถ้า `mailer.send` โยน error | ลบแถวนี้ (`DELETE … WHERE email = ? AND sent_at = ?`) แล้ว 502 `EMAIL_SEND_FAILED` "ส่งอีเมลไม่สำเร็จ ลองใหม่อีกครั้งในอีกสักครู่" · log แค่ `error.code \|\| error.name` |
| 9 | ลบแถวที่ `sent_at` เก่ากว่า 24 ชม. | 200 |

`RESEND_TOO_SOON` ตัวอย่าง
```json
{ "error": { "code": "RESEND_TOO_SOON", "message": "ขอรหัสใหม่ได้อีกครั้งใน 42 วินาที", "retry_after_s": 42 } }
```

### POST /auth/signup/verify-code

request
```json
{ "email": "nok@example.com", "code": "048213" }
```
200
```json
{ "signup_token": "q3V0dW1l…(43 ตัว base64url)", "expires_at": "2026-12-12T08:45:00.000Z" }
```

ลำดับการตรวจ

| # | เงื่อนไข | ผล |
|---|---|---|
| 1 | rate limit `signup-verify-ip` 30/15 นาที, `signup-verify-email` 15/15 นาที | 429 `RATE_LIMITED` |
| 2 | `email` ผิดรูปแบบ (เหมือน send-code) | 400 `VALIDATION` `fields.email` |
| 3 | `code` ไม่ใช่ string หรือหลังลบช่องว่าง (`/\s/g`) ไม่ตรง `^[0-9]{6}$` | 400 `VALIDATION` `fields.code = "ใส่รหัส 6 หลัก"` (ไม่นับครั้งผิด) |
| 4 | จองครั้ง: `UPDATE email_signups SET attempts = attempts + 1 WHERE email = ? AND attempts < 5 AND expires_at > ?` ถ้า `changes = 0` → อ่านแถว: ไม่มีแถวหรือ `expires_at ≤ now` | 400 `CODE_EXPIRED` "รหัสหมดอายุแล้ว กดส่งรหัสอีกครั้ง" (เมื่อไม่มีแถวให้เทียบ dummy hash ด้วยเพื่อให้เวลาใกล้เคียง) |
| 4b | `changes = 0` และ `attempts ≥ 5` | 400 `CODE_ATTEMPTS_EXCEEDED` "ใส่รหัสผิดครบ 5 ครั้งแล้ว กดส่งรหัสอีกครั้ง" |
| 5 | `verifyPassword(code, code_hash)` ไม่ผ่าน และ `attempts` (หลังจอง) < 5 | 400 `INVALID_CODE` "รหัสไม่ถูกต้อง เหลือโอกาสอีก N ครั้ง" + `attempts_left: N` + `fields.code` |
| 5b | ไม่ผ่าน และ `attempts` = 5 | 400 `CODE_ATTEMPTS_EXCEEDED` (ข้อความเดียวกับ 4b) |
| 6 | ผ่าน | `UPDATE … SET verified_at = now, token_hash = sha256hex(token), token_expires_at = now + 30 นาที` → 200 |

```json
{ "error": { "code": "INVALID_CODE", "message": "รหัสไม่ถูกต้อง เหลือโอกาสอีก 3 ครั้ง", "attempts_left": 3, "fields": { "code": "รหัสไม่ถูกต้อง เหลือโอกาสอีก 3 ครั้ง" } } }
```
- รหัสถูกซ้ำอีกครั้ง (ก่อน complete) ออก token ใหม่แทนตัวเดิม
- แถวหลอก (อีเมลที่มีบัญชีแล้ว) ทำงานผ่านทุกข้อเหมือนกัน แต่ไม่มีใครรู้รหัส

### POST /auth/signup/complete

request
```json
{ "signup_token": "q3V0dW1l…", "password": "maze-runner-8" }
```
201 → `{ user, permissions }` (user ตามตัวอย่างด้านบน: `has_password: true`, `email_verified: true`, `needs_display_name: true`) + `Set-Cookie: sid=…` (รูปแบบเดิม)

| # | เงื่อนไข | ผล |
|---|---|---|
| 1 | rate limit `signup-complete-ip` 10/ชม. | 429 `RATE_LIMITED` |
| 2 | registration ≠ `open` | 403 `REGISTRATION_CLOSED` |
| 3 | `password` ไม่ใช่ string หรือยาวไม่อยู่ใน 8–1024 | 400 `VALIDATION` `fields.password = "รหัสผ่านต้องยาวอย่างน้อย 8 ตัว"` |
| 4 | `signup_token` ไม่ใช่ string ยาว 20–100, ไม่พบ `token_hash`, หรือ `token_expires_at ≤ now` | 400 `SIGNUP_TOKEN_INVALID` "ขั้นตอนสมัครหมดอายุ เริ่มใหม่อีกครั้ง" |
| 5 | (ใน transaction) อีเมลของแถวมีบัญชีแล้ว (`findUserByEmailAnyStatus`) | ลบแถว แล้ว 409 `EMAIL_TAKEN` "อีเมลนี้มีบัญชีแล้ว ไปที่หน้าเข้าสู่ระบบ" |
| 6 | (ใน transaction เดียวกัน) `DELETE FROM email_signups WHERE token_hash = ?` ต้อง `changes = 1` (ไม่อย่างนั้น `SIGNUP_TOKEN_INVALID`) → `createUser({ email: row.email, displayName: emailLocalPart(row.email), password, emailVerifiedAt: now, needsDisplayName: true })` | — |
| 7 | audit `user.register` "สมัครสมาชิก <display_name> (อีเมล)" → revoke session เดิมใน cookie → `createSession` | 201 |
| 8 | unique ชนจากการแข่งกัน (Google สมัครพร้อมกัน) | 409 `EMAIL_TAKEN` |

- `toDisplayName(raw)` (ใหม่ 2026-12-12): แทนทุกตัวที่ไม่อยู่ใน `[\p{L}\p{Mn}\p{Mc}\p{N}]` หรืออยู่ในกลุ่มข้อ 4 ด้วยช่องว่าง → ยุบช่องว่าง → ลบเครื่องหมายประกอบที่อยู่ต้นคำ (`/(^| )[\p{Mn}\p{Mc}]+/gu` → `'$1'`) → ยุบช่องว่าง + `trim()` → ตัดที่ 40 code point → `trim()` อีกครั้ง · ผลลัพธ์ผ่าน `validateDisplayName` เสมอ ถ้าไม่ว่าง
- `emailLocalPart(email)` = `toDisplayName(ส่วนหน้า @)` ถ้าว่างใช้ `"สมาชิก"` (เช่น `nok.s_99@x.com` → `"nok s 99"`) · ใช้ทั้งสมัครด้วยอีเมลและ Google ที่ไม่มีชื่อ
- ชื่อเดิมในฐานข้อมูลไม่ต้องแก้ กฎใหม่ใช้ตอนตั้งหรือแก้ชื่อเท่านั้น
- `npm run create-owner --name` ต้องผ่าน `validateDisplayName` ด้วย ไม่ผ่าน → พิมพ์ข้อความ error แล้ว exit 1 (เก็บค่าที่ยุบช่องว่างแล้ว)

### PATCH /me

perm: login (`requireLogin`) · rate limit `profile-user` 20/15 นาที

request
```json
{ "display_name": "นกน้อย" }
```
200 → `{ user, permissions }` (`needs_display_name: false`)
- ตรวจ `validateDisplayName` (**ผู้ใช้ตัดสิน 2026-12-12: ชื่อมีได้แค่ตัวอักษรกับตัวเลข ห้ามอีโมจิ**)
  1. ต้องเป็น string → `trim()` → ยุบช่องว่างที่ติดกัน (`/\s+/g` → `' '`)
  2. ยาว 1–40 code point
  3. ทั้งชื่อต้องตรง `/^[\p{L}\p{N}][\p{L}\p{Mn}\p{Mc}\p{N}]*( [\p{L}\p{N}][\p{L}\p{Mn}\p{Mc}\p{N}]*)*$/u` คือแต่ละคำขึ้นต้นด้วยตัวอักษรหรือตัวเลข แล้วตามด้วยตัวอักษร ตัวเลข หรือเครื่องหมายประกอบ (`\p{Mn}\p{Mc}` = สระบน/ล่างและวรรณยุกต์ไทย) · เว้นวรรคเดียวระหว่างคำ (เช่น "สมชาย ใจดี") · กันวรรณยุกต์ลอยและ Zalgo
  4. ห้ามมี `/[\p{Default_Ignorable_Code_Point}\p{Extended_Pictographic}]/u` · ครอบ variation selector (FE00–FE0F, E0100–E01EF), ตัวที่มองไม่เห็น (Hangul filler ㅤ, U+180B, U+034F, U+17B4 ฯลฯ) และอักษรที่เป็นอีโมจิด้วย (เช่น ℹ U+2139) · ไม่มีอักษรไทยตัวไหนอยู่ในสองกลุ่มนี้ (QA 2026-12-12)
  - ไม่ผ่าน → 400 `VALIDATION` `fields.display_name = "ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว"`
  - หน้าเว็บใช้กฎเดียวกันทุกข้อ (`features/auth/validate.js`) และบอกกฎใต้ช่องชื่อ
- เก็บค่าหลัง trim + ยุบช่องว่าง · `UPDATE users SET display_name = ?, needs_display_name = 0 WHERE id = ?`
- audit `user.profile` "ตั้งชื่อที่แสดงเป็น <ชื่อ>" + before `{ display_name }` / after `{ display_name }` (เขียนทุกครั้งที่สำเร็จ รวมตอนบันทึกชื่อเดิมจากหน้า `/welcome`)
- 401 `UNAUTHENTICATED` เมื่อไม่ล็อกอิน · ฟิลด์อื่นใน body ไม่สนใจ

### อีเมลที่ส่ง (ภาษาไทย, text + html แบบเรียบ, ไม่มีลิงก์ ไม่มีรูป)

`<site>` = `site_settings.title` (ค่าเริ่มต้น `mBot2 Maze Ops`) · ผู้ส่ง `{ name: MAIL_FROM_NAME, address: GMAIL_USER }`

**แบบรหัสยืนยัน**
- หัวเรื่อง: `รหัสยืนยันการสมัครสมาชิก <site>` (ห้ามใส่รหัสในหัวเรื่อง)
- เนื้อหา (text)
  ```
  รหัสยืนยันของคุณคือ 048213

  ใส่รหัสนี้ในหน้าสมัครสมาชิก รหัสใช้ได้ 10 นาที
  ถ้าคุณไม่ได้สมัครสมาชิก <site> ไม่ต้องทำอะไร อีเมลนี้จะไม่มีผลกับคุณ
  ห้ามบอกรหัสนี้กับใคร ทีมงานจะไม่ขอรหัสนี้จากคุณ
  ```

**แบบมีบัญชีแล้ว**
- หัวเรื่อง: `มีคนขอสมัครสมาชิก <site> ด้วยอีเมลของคุณ`
- เนื้อหา (text)
  ```
  มีการขอสมัครสมาชิกด้วยอีเมลนี้ แต่อีเมลนี้มีบัญชีใน <site> อยู่แล้ว
  เข้าสู่ระบบได้ที่หน้าเข้าสู่ระบบของเว็บ ด้วยวิธีที่ใช้ตอนสมัคร (Google หรืออีเมลและรหัสผ่าน)
  ถ้าคุณไม่ได้ทำรายการนี้ ไม่ต้องทำอะไร บัญชีของคุณยังปลอดภัย
  ```
- html ของทั้งสองแบบมีข้อความเดียวกัน ค่าทุกตัวที่แทรกต้อง escape HTML (`<site>` มาจากหลังบ้าน)

### ค่าตั้ง (backend/.env)

| ตัวแปร | บังคับ | หมายเหตุ |
|---|---|---|
| `GMAIL_USER` | ใช่ (เพื่อเปิด) | อีเมล Gmail ผู้ส่ง · trim |
| `GMAIL_APP_PASSWORD` | ใช่ (เพื่อเปิด) | App Password 16 ตัว · ตัดช่องว่างทั้งหมดตอนอ่าน (`replace(/\s+/g, '')`) · ห้าม log |
| `MAIL_FROM_NAME` | ไม่ | ค่าเริ่มต้น `mBot2 Maze Ops` · ตัด `\r` `\n` · ยาวไม่เกิน 100 |

- ตั้งไม่ครบ → `mailer = null` → `/site.email_signup = false`, send-code ตอบ 503 · เว็บส่วนอื่นทำงานปกติ
- transport: `smtp.gmail.com:465` `secure: true` (ตายตัว ไม่มีตัวแปรให้เปลี่ยน) · วิธีตั้งค่า: `docs/EMAIL_SETUP.md`

### หน้าเว็บ

- `/register`: ขั้น ก (Google + อีเมล) → ข (รหัส) → ค (รหัสผ่าน) ในหน้าเดียว · `signup_token` อยู่ใน state ของ component เท่านั้น
- หลัง complete สำเร็จ: อัปเดต user ใน auth context แล้ว `navigate('/welcome', { replace: true, state: { from: '/console' } })`
- `/welcome`: นอก `PublicLayout` (ข้าง `/login`, `/register`) ต้องล็อกอิน · `RequirePerm` พาผู้ใช้ที่ `needs_display_name === true` มาที่นี่ด้วย `state.from` = path เดิม · บันทึกแล้วไป `safeNextPath(state.from, false)`
- Google callback ไม่ต้องรู้เรื่อง `/welcome` (redirect ไป `next` ตามเดิม แล้ว guard พามาเอง)
- `/account`: ฟอร์มชื่อที่แสดง (`PATCH /me`) + ส่วนรหัสผ่านเดิม

## ซิม คอนโซลสด และรีเซ็ตซิม (2026-12-12 รอบ 3)

spec: `docs/superpowers/specs/2026-12-12-sim-reset-design.md` · ส่วนนี้รวม endpoint ซิม/ภารกิจสดที่มีอยู่แล้ว (เดิมอยู่แค่ใน spec เฟส 1) และของใหม่สำหรับปุ่มรีเซ็ต

| method | path | perm | หมายเหตุ |
|---|---|---|---|
| GET | /sim/worlds | console.use | `{ items: ["Map1_Walled", …] }` (เดิม) |
| GET | /sim/state | console.view | sim object (ด้านล่าง) + `lines` 200 บรรทัดล่าสุด |
| POST | /sim/preview | console.use | `{ count, world, build, headless }` → `{ commands: [string] }` (เดิม) |
| POST | /sim/build | console.use | → 202 sim object · audit `sim.build` (เดิม) |
| POST | /sim/start | console.use | `{ count, world, build, headless }` → 202 sim object · audit `sim.start` · **ใหม่:** ตั้ง `sim_session` (+1 ต่อผู้ใช้) และ `attempt = 1` ให้เอง ไม่รับจาก body |
| POST | /sim/stop?wait=1 | console.stop | → 202 sim object · audit `sim.stop` (เดิม) · ใช้ได้ระหว่าง `resetting` ด้วย |
| **POST** | **/sim/reset** | **console.stop** (+ ดูเงื่อนไข save) | **ใหม่** · รีเซ็ตหุ่นกลับจุดเริ่มโดยไม่ปิด Gazebo |
| GET | /mission/current | console.view | mission object (ด้านล่าง) |
| POST | /mission/save | console.use | `{ map_name?: string\|null }` → 201 `{ id }` · เฉพาะคนเริ่มรอบหรือ `data.view` · 409 `NOT_ENDED` / `SAVING` (เดิม) |
| POST | /mission/discard | console.use | → 204 · 409 `RUNNING` / `SAVING` (เดิม) |

### sim object (`GET /sim/state`, WS `snapshot.sim`, response ของ `/sim/*`)

```json
{
  "state": "running",
  "steps": { "build": "skip", "gazebo": "done", "bridge": "done", "link": "done" },
  "world": "Map1_Walled",
  "robots": 3,
  "headless": false,
  "started_at": "2026-12-12T08:00:00.000Z",
  "error": null,
  "building_only": false,
  "last_build_at": null,
  "sim_session": 4,
  "attempt": 2,
  "reset_started_at": null,
  "reset_available": true
}
```

| ฟิลด์ใหม่ | ชนิด | ความหมาย |
|---|---|---|
| `state` | เพิ่มค่า `"resetting"` | `idle` · `building` · `launching` · `running` · `resetting` · `stopping` |
| `sim_session` | int \| null | ทดลองครั้งที่ X · null เมื่อ `idle` หรือ build อย่างเดียว |
| `attempt` | int \| null | รอบที่ N ของครั้งทดลองนี้ · ระหว่าง `resetting` ยังเป็นรอบที่เพิ่งจบ · +1 เมื่อรีเซ็ตสำเร็จ · null เมื่อ `idle` |
| `reset_started_at` | ISO 8601 UTC \| null | ตั้งเมื่อเข้า `resetting` · null เมื่อไม่ได้รีเซ็ต |
| `reset_available` | boolean | true เมื่อ ROS เชื่อมและ `/maze_sim/reset` มีโหนดให้บริการ · false = ปุ่มรีเซ็ต disabled |
| `error` | เพิ่มรหัส `RESET_FAILED` | `{ code: "RESET_FAILED", message }` ขณะ `state === "running"` · หายเมื่อรีเซ็ตสำเร็จหรือ start ใหม่ |

### mission object (`GET /mission/current`, WS `snapshot.mission`)

ของเดิม (`phase`, `world`, `robot_count`, `started_at`, `ended_at`, `started_by`, `result`, `goal_at`, `analysis`) + 2 ฟิลด์ใหม่:

```json
{ "phase": "recording", "world": "Map1_Walled", "robot_count": 3, "started_at": "2026-12-12T08:03:10.000Z",
  "ended_at": null, "started_by": "u_123", "result": "stop", "goal_at": {}, "analysis": { "…": "…" },
  "sim_session": 4, "attempt": 2 }
```
`sim_session`, `attempt` = null เมื่อ `phase === "idle"`

### POST /sim/reset

request:
```json
{ "save": true, "map_name": "ทางลัดรอบสอง" }
```
| ฟิลด์ | ชนิด | กฎ |
|---|---|---|
| `save` | boolean | บังคับ · true = บันทึกรอบปัจจุบัน (flow เดียวกับ `/mission/save`) แล้วรีเซ็ต · false = ทิ้งผลแล้วรีเซ็ต |
| `map_name` | string \| null | ไม่บังคับ · ตรวจเมื่อ `save: true` เท่านั้น · 1–60 ตัวหลัง trim · ว่าง/null = ไม่ตั้งชื่อ |

response 202 (sim object + 1 ฟิลด์):
```json
{
  "state": "resetting",
  "steps": { "build": "skip", "gazebo": "done", "bridge": "done", "link": "done" },
  "world": "Map1_Walled", "robots": 3, "headless": false,
  "started_at": "2026-12-12T08:00:00.000Z", "error": null,
  "building_only": false, "last_build_at": null,
  "sim_session": 4, "attempt": 1, "reset_started_at": "2026-12-12T08:03:05.120Z", "reset_available": true,
  "saved_mission_id": 57
}
```
- `saved_mission_id`: id ภารกิจที่เพิ่งบันทึก หรือ null เมื่อ `save: false`
- ถ้าซิมถูกหยุดระหว่างบันทึก: ยังตอบ 202 พร้อม `saved_mission_id` แต่ `state` เป็น `stopping`/`idle` และไม่เรียก ROS
- ผลรีเซ็ตจริงมาทาง WS/`GET /sim/state`:
  - สำเร็จ = `state: "running"` และ `attempt` +1
  - ล้มเหลว = `state: "running"` + `error.code: "RESET_FAILED"` และ `attempt` เท่าเดิม
  - backend รอ response จากหุ่นไม่เกิน 10 วินาที และรอ team state รอบใหม่อีกไม่เกิน 10 วินาที

errors:
| status | code | เมื่อ |
|---|---|---|
| 400 | VALIDATION | body ไม่ใช่ object · `save` ไม่ใช่ boolean (`fields.save`) · `map_name` ผิด (`fields.map_name`) |
| 401 | UNAUTHENTICATED | ไม่ได้ล็อกอิน |
| 403 | FORBIDDEN | ไม่มี `console.stop` · `save: true` แต่ไม่มี `console.use` · `save: true` กับรอบของคนอื่นโดยไม่มี `data.view` |
| 409 | NOT_RUNNING | `state` ไม่ใช่ `running` (เช่น `idle`, `launching`, `stopping`) |
| 409 | BUSY | กำลัง `resetting` อยู่แล้ว |
| 409 | SAVING | กำลังบันทึกภารกิจอยู่ |
| 409 | NOTHING_TO_SAVE | `save: true` แต่ไม่มีรอบให้บันทึก (`mission.phase === "idle"` เช่น หลังรีเซ็ตล้ม) |
| 503 | RESET_UNAVAILABLE | ROS ไม่เชื่อม · ไม่มีโหนดให้บริการ `/maze_sim/reset` · team state ไม่มี `run_id` |
| 503 | MAINTENANCE | โหมดปิดปรับปรุง (เดิม) |

- 503 `RESET_UNAVAILABLE` และ 4xx ทั้งหมด: ไม่มีอะไรเปลี่ยน (sim, recorder, store, audit)
- บันทึกล้ม (5xx): ซิมกลับ `running` · `mission.phase` ค้าง `ended` (บันทึกหรือทิ้งด้วยปุ่มเดิมได้) · ไม่เขียน audit `sim.reset`
- audit `sim.reset` · targetType `sim` · targetId = world · after `{ save, sim_session, attempt_ended, saved_mission_id }` · ถ้าบันทึกมี `mission.save` อีกแถว
- ไม่มี pagination (ไม่ใช่รายการ)

### WebSocket `/ws/telemetry`

ไม่มีชนิดข้อความใหม่ (`hello`, `log`, `simlog`, `snapshot` เดิม) · `snapshot.sim` และ `snapshot.mission` มีฟิลด์ใหม่ตามด้านบน
- เข้า `resetting`: backend ล้าง log/แผนที่/เส้นทางของรอบเดิม → `snapshot.map` ว่าง · หน้าเว็บล้าง log ของตัวเองเมื่อเห็น `running → resetting`

### GET /missions และ GET /missions/:id (เพิ่มฟิลด์)

- `GET /missions` แต่ละ item เพิ่ม `"sim_session": 4, "attempt": 2` (null สำหรับภารกิจก่อนฟีเจอร์นี้) · pagination เดิม
- `GET /missions/:id` → `env` อาจมี `sim_session`, `attempt` และ `end_reason` เป็น `"stopped"` · `"crashed"` · `"reset"`

### ROS ที่ backend แตะ (ฝั่งหุ่นดู `robot-code-changes.md` ส่วน "รีเซ็ตซิม")

| ชื่อ | ชนิด | backend ทำอะไร |
|---|---|---|
| `/maze_sim/reset` | `std_srvs/srv/Trigger` | เรียกด้วย request `{}` · อ่าน `success` (bool), `message` (string ตัดที่ 200 ตัว) |
| `/maze_team/state` | `std_msgs/msg/String` JSON | subscribe เดิม · ใช้ `run_id` (string) ตัดสินว่ารีเซ็ตเสร็จ |

## หน้ารันซิมและคอนโซล (2026-12-13)

spec: `docs/superpowers/specs/2026-12-13-sim-run-page-design.md` · plan: `docs/superpowers/plans/2026-12-13-sim-run-page.md`
ต่อจากส่วน "ซิม คอนโซลสด และรีเซ็ตซิม" ด้านบน · ทุก endpoint ใช้ `requirePerm` (guest → 403 `TRIAL_NOT_ALLOWED`, ไม่ล็อกอิน → 401) · ไม่มี pagination (ไม่ใช่รายการ)

| method | path | perm | หมายเหตุ |
|---|---|---|---|
| GET | /sim/worlds/:world/layout | console.use | **ใหม่** · ผังมุมบนของสนามจากไฟล์ `.sdf` ที่ launch เปิด · ใช้ทั้งตัวอย่างก่อนรันและพื้นหลังแผนที่ |
| POST | /mission/save | console.use | **เงื่อนไขเปลี่ยน** · รับรอบที่ `recording` + `finished_at` ด้วย (ปิดรอบเองแล้วบันทึก ซิมยังเปิด) |
| POST | /mission/discard | console.use | **เงื่อนไขเปลี่ยน** · รับรอบที่ `recording` + `finished_at` ด้วย · เฉพาะคนเริ่มรอบหรือ `data.view` (เหมือน save) ไม่ใช่ → 403 `FORBIDDEN` "ทิ้งผลได้เฉพาะคนที่เริ่มภารกิจนี้" (ตรวจหลัง 409 `SAVING`/`RUNNING`) |
| GET | /mission/current | console.view | mission object เพิ่ม `finished_at`, `goal_elapsed_s` |
| GET | /missions/:id | เจ้าของ หรือ data.view | `robots[]` เพิ่ม `goal_elapsed_s` |

### GET /sim/worlds/:world/layout

```json
{
  "world": "MapReal1",
  "frame": "world",
  "bounds": { "min_x": -1.6, "min_y": -1.2, "max_x": 1.9, "max_y": 1.2 },
  "lines": [ { "x": -0.8, "y": 0.6, "w": 0.025, "h": 0.425, "yaw": 0 } ],
  "walls": [ { "x": 0.2, "y": -0.6, "w": 0.4, "h": 0.02, "yaw": 0 } ],
  "starts": [ { "x": -1.45, "y": -0.8, "w": 0.3, "h": 0.3, "yaw": 0 } ],
  "goals": [ { "x": 1.75, "y": 0.8, "w": 0.3, "h": 0.3, "yaw": 0 } ]
}
```
- `frame: "world"` = frame ของ Gazebo (+x ตะวันออก, +y เหนือ, เมตร) ตรงกับพิกัดใน team state/แผนที่สด วางซ้อนได้โดยไม่ต้องแปลง
- แต่ละรูปเป็นสี่เหลี่ยม: `x`, `y` จุดกลาง (ม.) · `w` ยาวตามแกน x ก่อนหมุน (ม.) · `h` ตามแกน y ก่อนหมุน (ม.) · `yaw` เรเดียน ทวนเข็มจาก +x · ปัด 3 ตำแหน่ง
- `lines` เส้นดำที่หุ่นวิ่งตาม · `walls` กำแพง · `starts` แผ่นจุดเริ่ม · `goals` แผ่นเป้าหมาย (หลายแผ่นได้)
- `bounds` ครอบทุกรูปหลังหมุน · `null` เมื่อไม่มีรูป (ทุก array ว่าง, ตอบ 200)
- กติกาแปลงไฟล์: spec ข้อ 6.1

| status | code | เมื่อ |
|---|---|---|
| 401 | UNAUTHENTICATED | ไม่ได้ล็อกอิน |
| 403 | FORBIDDEN / TRIAL_NOT_ALLOWED | ไม่มี `console.use` / guest |
| 404 | NOT_FOUND | `world` ไม่อยู่ใน `GET /sim/worlds` หรือไฟล์หายระหว่างอ่าน · "ไม่พบสนามนี้" |
| 422 | WORLD_UNREADABLE | ไฟล์ > 2 MB, รูป > 10,000 หรืออ่านไม่ได้ · "อ่านผังของสนามนี้ไม่ได้" |

### POST /mission/save และ POST /mission/discard (เงื่อนไขเปลี่ยน)

path, perm, body, response และ audit เหมือนเดิม (ดูส่วน "ซิม คอนโซลสด และรีเซ็ตซิม") · ที่เปลี่ยนคือรอบที่รับได้:

| mission | ซิม | save | discard |
|---|---|---|---|
| `ended` | ใดก็ได้ | 201 (เดิม) | 204 (เดิม) |
| `recording` + `finished_at` (หุ่นถึงครบ) | `running` | **201** · backend ปิดรอบ `end_reason: "finished"` แล้วบันทึกในคำขอเดียว · ซิมยังวิ่ง | **204** · ซิมยังวิ่ง |
| `recording` ยังไม่ถึงครบ | ใดก็ได้ | 409 `NOT_ENDED` (เดิม) | 409 `RUNNING` (เดิม) |
| `idle` | ใดก็ได้ | 409 `NOT_ENDED` (เดิม) | 204 (เดิม) |

- ตรวจ `SAVING`, สถานะรอบ, เจ้าของ (403) และ `map_name` (400) **ก่อน** ปิดรอบ · ไม่ผ่านข้อใด รอบยัง `recording`
- หน้าเว็บ "บันทึกแล้วจบ" / "ทิ้งผลแล้วจบ" = save|discard สำเร็จก่อน แล้วค่อย `POST /sim/stop` · ล้มที่ save/discard = ไม่ปิดซิม
- รีเซ็ตตอนผลค้างใช้ `/sim/reset { save }` คำขอเดียวแบบเดิม · หลังบันทึก/ทิ้งแล้วใช้ `{ save: false }`
- ไม่มี `POST /mission/end` (ตัดออกจากแบบร่าง เพราะ UI ไม่มีจังหวะ "จบแต่ยังไม่ปิดซิม")
- `env.end_reason` ค่าใหม่ `"finished"`

### mission object (เพิ่ม 2 ฟิลด์)

```json
{ "phase": "recording", "world": "MapReal1", "robot_count": 2, "started_at": "2026-12-13T08:00:00.000Z",
  "ended_at": null, "finished_at": "2026-12-13T08:02:13.400Z", "started_by": "u_123",
  "sim_session": 3, "attempt": 1, "result": "ok",
  "goal_at": { "mbot1": "2026-12-13T08:01:25.100Z", "mbot2": "2026-12-13T08:02:13.400Z" },
  "goal_elapsed_s": { "mbot1": 85.1, "mbot2": 133.4 }, "analysis": { "…": "…" } }
```

| ฟิลด์ | ชนิด | ความหมาย |
|---|---|---|
| `finished_at` | ISO 8601 UTC \| null | เวลาที่หุ่นตัวสุดท้ายถึงเป้าหมาย (ครบ `robot_count`) · null = ยังไม่ครบหรือ idle · หน้าเว็บหยุดนาฬิกาที่ค่านี้ |
| `goal_elapsed_s` | `{ [robot_ns]: number }` | วินาที (ปัด 0.1) จาก `started_at` ถึง `goal_at[ns]` · มีเฉพาะหุ่นที่ถึงแล้ว · `{}` เมื่อ idle |

เวลาเป็น wall clock ที่ backend เห็นข้อความ `/maze_team/state` (`robots[ns].state === "GOAL_REACHED"`) ไม่ใช่เวลาจำลอง

### GET /missions/:id (robots เพิ่ม 1 ฟิลด์)

```json
"robots": [
  { "mission_id": 57, "robot_ns": "mbot1", "display_name": "MBOT1", "color": "#FF6B1A",
    "reached_goal_at": "2026-12-13T08:01:25.100Z", "distance_m": 6.42, "goal_elapsed_s": 85.1 },
  { "mission_id": 57, "robot_ns": "mbot2", "display_name": "MBOT2", "color": "#1B9BD1",
    "reached_goal_at": null, "distance_m": 4.1, "goal_elapsed_s": null }
]
```
- `goal_elapsed_s` คำนวณตอนอ่านจาก `reached_goal_at - started_at` · null = ไม่ถึง · ภารกิจเก่าก็ได้ค่า
- `duration_s` ของภารกิจใหม่ที่หุ่นถึงครบ = เวลาจนตัวสุดท้ายถึง (ดู data-model)

### WebSocket / ROS
ไม่มีชนิดข้อความ topic หรือ service ใหม่ · `snapshot.mission` มีฟิลด์ตามด้านบน

## Dashboard เจ้าของระบบ (2026-12-13)

spec: `docs/superpowers/specs/2026-12-13-owner-dashboard-design.md` · ถ้าขัดกับตารางด้านบน ให้ยึดส่วนนี้
วัน (`day`, `period.*`) เป็นวันตามปฏิทินไทย UTC+7 รูปแบบ `YYYY-MM-DD` · เวลา (`at`) เป็น ISO 8601 UTC

### GET /admin/dashboard?range=7d|30d|all
perm: `admin.access` + `dash.view` · ค่าเริ่มต้น `7d` · ไม่มี pagination · `range` อื่น → 400 `VALIDATION`

```json
{
  "range": "7d",
  "period": { "from": "2026-12-07", "to": "2026-12-13", "previous_from": "2026-11-30", "previous_to": "2026-12-06" },
  "health": [
    { "key": "server", "label": "เซิร์ฟเวอร์", "status": "ok", "text": "ทำงาน 3 วัน · Node v22.12.0" },
    { "key": "database", "label": "ฐานข้อมูล", "status": "ok", "text": "SQLite · 12 MB" },
    { "key": "backup", "label": "สำรองข้อมูล", "status": "warn", "text": "ล่าสุด 30 ชม. ที่แล้ว (เกิน 26 ชม.)" },
    { "key": "disk", "label": "ดิสก์", "status": "ok", "text": "ว่าง 40 GB จาก 250 GB (16%)" },
    { "key": "ros", "label": "ROS", "status": "bad", "text": "ยังไม่เชื่อม" },
    { "key": "sim", "label": "ซิม", "status": "ok", "text": "ไม่มีซิมรันอยู่" }
  ],
  "todo": [
    { "kind": "failed_logins", "severity": "bad", "count": 23, "text": "เข้าสู่ระบบไม่สำเร็จ 23 ครั้งใน 24 ชม. (มากผิดปกติ)", "link": "/admin/audit" }
  ],
  "kpi": {
    "visitors": { "current": { "members": 120, "trials": 45 }, "previous": { "members": 100, "trials": 30 } },
    "new_members": { "current": { "count": 12 }, "previous": { "count": 9 } },
    "missions": { "current": { "count": 80, "ok": 52 }, "previous": { "count": 70, "ok": 40 } },
    "trial_signups": { "current": { "count": 5 }, "previous": { "count": 3 } }
  },
  "tracking_since": "2026-12-13",
  "per_day": [ { "day": "2026-12-13", "members": 22, "trials": 9 } ],
  "funnel": { "sim_builds": 10, "sim_starts": 95, "saved": 80, "goal_ok": 52 },
  "security": {
    "failed_logins": { "current": 31, "previous": 12, "last_24h": 23, "threshold_24h": 20 },
    "role_changes": [ { "id": 812, "at": "2026-12-12T09:30:00.000Z", "actor_name": "ดั๊ก", "target_name": "นก", "from_role": "member", "to_role": "admin" } ]
  },
  "recent": [ { "id": 815, "at": "2026-12-13T02:10:00.000Z", "label": "ระงับบัญชี", "summary": "ระงับ นก · สแปม", "actor_name": "ดั๊ก" } ]
}
```

| ฟิลด์ | กฎ |
|---|---|
| `period` | `range=all` → `from` = วันของ `users.created_at` เก่าสุด (ไม่มี = วันนี้) · `previous_from`, `previous_to` = null |
| `health[]` | ครบ 6 รายการเสมอ เรียง `server, database, backup, disk, ros, sim` · `status ∈ ok, warn, bad` · เกณฑ์อยู่ใน spec ข้อ 4.1 (`system/health.js`) |
| `todo[]` | `kind ∈ backup, disk, sim_failed, failed_logins, suspended, messages, owners, maintenance` (เรียงตามนี้ แสดงเฉพาะที่เข้าเงื่อนไข) · `severity ∈ warn, bad` · `count` มีเฉพาะ `failed_logins`, `suspended`, `messages` · `suspended` นับเฉพาะ `status = 'suspended'` |
| `kpi.*.previous` | null เมื่อ `range=all` |
| `kpi.visitors` | ผลรวมรายวันจาก `daily_visits` (ไม่ใช่คนไม่ซ้ำทั้งช่วง) |
| `kpi.missions` | ไม่นับที่ลบ · `ok` = `result = 'ok'` · % คำนวณที่หน้าเว็บ |
| `kpi.trial_signups` | บัญชีที่สร้างขณะมี session guest ที่ยังไม่หมด · อัตรา = `count / visitors.current.trials` คำนวณที่หน้าเว็บ |
| `tracking_since` | วันแรกใน `daily_visits` · null = ยังไม่เคยนับ |
| `per_day[]` | **ตัดออกในรอบ 2** · 7 / 30 / 30 (all) แถว ครบทุกวัน เรียงเก่า → ใหม่ · ไม่มีแถว = 0 |
| `funnel` | **ตัดออกในรอบ 2 (แทนด้วย `sim_usage`)** · ช่วงนี้ · `saved`, `goal_ok` = `kpi.missions.current.count`, `.ok` |
| `security.failed_logins` | **รอบ 2 ย้ายไป `failed_logins`** · `current`/`previous` ตาม range (previous null เมื่อ all) · `last_24h` ไม่ขึ้นกับ range · `threshold_24h` = 20 |
| `security.role_changes[]` | **ตัดออกในรอบ 2 (อยู่ในแท็บความปลอดภัย)** · audit `role.change` 5 แถวล่าสุด · `from_role`/`to_role ∈ member, admin, owner, null` · ชื่อ null = ผู้ใช้ที่ลบแล้ว/ระบบ |
| `recent[]` | **ตัดออกในรอบ 2 (แทนด้วย `activity`)** · 8 แถวล่าสุดของ action สำคัญ (รายการใน spec ข้อ 4.5) · **ไม่มีฟิลด์ `action`** ใช้ `label` ภาษาไทย · `actor_name` null = ระบบ |

ฟิลด์ที่ **ถูกตัด** จาก response เดิม: `sim`, `lessons`, `worlds`, `lesson_completion`, `members_total`, `online`, `results`, `failed_logins` (ย้ายไป `security`), `kpi.users`, `kpi.active_7d`, `kpi.missions_range`, `kpi.missions_week`, `kpi.lesson_readers`, `per_day[].missions`, `per_day[].ok`

errors: 400 `VALIDATION` · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` / `TRIAL_NOT_ALLOWED`

### GET /admin/system (เพิ่มฟิลด์)
ฟิลด์เดิมครบ + `health` (array เดียวกับ dashboard)

### GET /admin/dashboard/export.csv?range=7d|30d|all
perm: `admin.access` + `dash.view` · ไม่เขียน audit (อ่านอย่างเดียว)
- `Content-Type: text/csv; charset=utf-8` · `Content-Disposition: attachment; filename="dashboard-<range>-<วันนี้ไทย YYYY-MM-DD>.csv"`
- body = UTF-8 BOM + บรรทัดคั่นด้วย `\r\n`:
  1. `ช่วงเวลา,<from> ถึง <to> (เวลาไทย)` (all: `ช่วงเวลา,ทั้งหมด ถึง <to> (เวลาไทย)`)
  2. `เทียบกับ,<previous_from> ถึง <previous_to>` (all: `เทียบกับ,ไม่มี`)
  3. บรรทัดว่าง
  4. `ตัวชี้วัด,ช่วงนี้,ช่วงก่อน` แล้ว 7 แถวตามลำดับ: `ครั้งที่สมาชิกเข้าใช้ (นับวันละครั้งต่อคน)`, `ผู้ลองใช้ (guest)`, `สมาชิกใหม่`, `ภารกิจที่บันทึก`, `ภารกิจที่ถึงเป้าหมายครบ`, `ผู้ลองใช้ที่สมัครเป็นสมาชิก`, `เข้าสู่ระบบไม่สำเร็จ` (ช่วงก่อนว่างเมื่อ all)
  5. บรรทัดว่าง
  6. `วันที่,สมาชิกที่เข้าใช้,ผู้ลองใช้ (guest),ผู้ลองใช้ที่สมัครเป็นสมาชิก,สมาชิกใหม่,ภารกิจที่บันทึก,ภารกิจที่ถึงเป้าหมายครบ` แล้วแถวละวันจาก `from` ถึง `to` (ไม่เกิน 3660 แถว) · ทุกบรรทัดรวมบรรทัดสุดท้ายจบด้วย `\r\n`
- กัน CSV injection: string ที่ขึ้นต้น `=` `+` `-` `@` แท็บ `\r` เติม `'` นำหน้า · มี `,` `"` `\r` `\n` ครอบด้วย `"` · number ไม่แตะ · ใช้กับ `/admin/audit/export.csv` ด้วย
- errors: 400 `VALIDATION` · 401 · 403 `FORBIDDEN` / `TRIAL_NOT_ALLOWED`

## Dashboard รอบ 2 (2026-12-13)

spec: `docs/superpowers/specs/2026-12-13-dashboard-round2-design.md` (ข้อความไทยทุกจุดอยู่ใน spec ข้อ 6) · ถ้าขัดกับส่วน "Dashboard เจ้าของระบบ" ให้ยึดส่วนนี้
ทุก endpoint อ่านอย่างเดียว ไม่เขียน audit · ต้อง `admin.access` + perm ที่ระบุ · errors ร่วม: 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` / `TRIAL_NOT_ALLOWED` · ไม่มี migration

### GET /admin/dashboard (shape รอบ 2) · `dash.view`
- คงเดิม: `range, period, health, todo, kpi, tracking_since`
- ตัด: `per_day`, `funnel`, `security`, `recent`
- `todo[kind=failed_logins].link` = `/admin/audit?action=auth.failed`
- ใหม่:
```json
{
  "sim_usage": { "steps": [
    { "key": "build", "people": 6, "count": 10 }, { "key": "start", "people": 18, "count": 95 },
    { "key": "save", "people": 15, "count": 80 }, { "key": "goal", "people": 11, "count": 52 }
  ] },
  "failed_logins": { "current": 31, "previous": 12, "last_24h": 23, "threshold_24h": 20 },
  "activity": {
    "all":      { "total": 57, "link": "/admin/audit?group=important&from=2026-12-06T17:00:00.000Z", "items": [] },
    "security": { "total": 33, "link": "/admin/audit?group=security&from=2026-12-06T17:00:00.000Z", "items": [
      { "id": 902, "at": "2026-12-13T03:12:00.000Z", "first_at": "2026-12-13T03:01:00.000Z", "label": "เข้าสู่ระบบไม่สำเร็จ",
        "summary": "เข้าสู่ระบบไม่สำเร็จ 5 ครั้ง · บัญชี so•••@gmail.com", "actor_name": null, "count": 5, "failed": true }
    ] },
    "users":    { "total": 20, "link": "/admin/audit?group=users&from=2026-12-06T17:00:00.000Z", "items": [] },
    "system":   { "total": 4,  "link": "/admin/audit?group=system&from=2026-12-06T17:00:00.000Z", "items": [] }
  }
}
```
| ฟิลด์ | กฎ |
|---|---|
| `sim_usage.steps[]` | ครบ 4 เรียง `build, start, save, goal` · ช่วงนี้เท่านั้น · `people` = คนไม่ซ้ำ · `count` = ครั้ง (build/start จาก audit `sim.build`/`sim.start`, `actor_id` ไม่ null) หรือภารกิจ (save = ไม่ลบ, goal = `result='ok'`) · `save.count` = `kpi.missions.current.count`, `goal.count` = `kpi.missions.current.ok` |
| `failed_logins` | ค่าเดียวกับ `security.failed_logins` ของรอบ 1 |
| `activity.<tab>` | tab ∈ `all, security, users, system` ครบเสมอ · กรองตาม range |
| `.total` | แถว audit ดิบของกลุ่มในช่วง (ไม่ยุบ) |
| `.link` | `/admin/audit?group=<important\|security\|users\|system>` + `&from=<ISO เริ่มช่วง>` (ไม่มี `from` เมื่อ all) |
| `.items[]` | ≤ 8 ใหม่ → เก่า หลังยุบเข้าสู่ระบบไม่สำเร็จที่ติดกัน (บัญชีเดียวกันหรือ IP เดียวกัน) · **ไม่มี `action`, `ip`** · บัญชีในข้อความถูกปิดบัง (`so•••@gmail.com`) · `count ≥ 1` · `failed` true เฉพาะแถวเข้าสู่ระบบไม่สำเร็จ · `first_at` = แถวเก่าสุดของกลุ่ม · role.change summary = `เปลี่ยนบทบาท <ชื่อ>: <เดิม> → <ใหม่>` (ไทย) |

กลุ่ม (ค่าคงที่ `backend/src/admin/actions.js`):
- `security`: `auth.failed, auth.google_link, role.change, user.password, user.create_owner`
- `users`: `user.register, user.suspend, user.ban, user.unsuspend, user.delete, invite.create`
- `system`: `settings.update, backup.run, backup.test, backup.restore, lesson.trash, mission.delete`
- `important` = รวม 3 กลุ่ม · ชื่อไทยทุก action อยู่ใน spec ข้อ 5.3 (ไม่รู้จัก = `อื่น ๆ`)

### GET /admin/dashboard/visits?unit=day|month|year&at= · `dash.view`
| unit | at | แท่ง |
|---|---|---|
| `day` (ค่าเริ่มต้น) | `YYYY-MM` (ค่าเริ่มต้น = เดือนนี้ ไทย) | ทุกวันของเดือน |
| `month` | `YYYY` (ค่าเริ่มต้น = ปีนี้) | 12 เดือน |
| `year` | ไม่ใช้ | ปีของ `tracking_since` (null = ปีนี้) ถึงปีนี้ |
```json
{
  "unit": "day", "at": "2026-12", "tracking_since": "2026-12-05",
  "prev_at": "2026-11", "next_at": null, "up": { "unit": "month", "at": "2026" },
  "buckets": [ { "key": "2026-12-06", "members": 14, "trials": 3, "weekend": true, "before_tracking": false, "future": false } ],
  "summary": { "total": 412, "counted_days": 9, "avg_per_day": 45.8, "max": { "key": "2026-12-11", "total": 61 },
    "previous": { "at": "2026-11", "total": 0, "avg_per_day": null } }
}
```
- `buckets` ครบทุกช่อง เก่า → ใหม่ · เดือน/ปี = **ผลรวมรายวัน** ของ `daily_visits` (ไม่ใช่คนไม่ซ้ำ)
- **(เพิ่ม 2026-12-13, ผู้ใช้ตัดสิน)** ทุก bucket มี `counted_days` (วันในช่องที่ ≥ tracking_since และ ≤ วันนี้), `avg_members`, `avg_trials` (= ผลรวม / counted_days ปัดทศนิยม 2 ตำแหน่ง · null ถ้า counted_days = 0) · หน้าเว็บมุมมองเดือน/ปีใช้ **ค่าเฉลี่ยต่อวัน** เป็นความสูงแท่ง · unit=day: counted_days เป็น 0 หรือ 1 และ avg = ค่าของวันนั้น · `summary.max` เมื่อ unit=month/year ให้เลือกช่องที่ค่าเฉลี่ยรวม (avg_members + avg_trials) สูงสุด และเพิ่ม `max.avg`
- `weekend` เฉพาะ unit=day (เสาร์/อาทิตย์ ไทย) · `before_tracking` = วันสุดท้ายของช่อง < `tracking_since` (หรือ tracking null) · `future` = วันแรกของช่อง > วันนี้
- `prev_at` null เมื่อหน้าต่างก่อนอยู่ก่อนเริ่มนับทั้งหมดหรือ unit=year · `next_at` null เมื่อหน้าต่างนี้มีวันนี้หรือ unit=year · `up`: day → month, month → `{unit:"year", at:null}`, year → null
- `summary.counted_days` = วันในหน้าต่างที่ ≥ tracking_since และ ≤ วันนี้ · `avg_per_day` = total / counted_days ปัดทศนิยม 2 ตำแหน่ง (null ถ้า 0) · `max` เท่ากันเอาช่องแรก (null ถ้า total 0) · `previous` null เมื่อ unit=year หรือก่อนเริ่มนับทั้งหมด
- 400 `VALIDATION` `ช่วงเวลาไม่ถูกต้อง`: unit อื่น · at ผิดรูปแบบ · ปี < 2020 · หน้าต่างในอนาคต

### GET /admin/dashboard/visits/export.csv?unit=&at= · `dash.view`
params/validation เหมือนข้างบน · `filename="visits-<unit>-<at|all>.csv"` · UTF-8 BOM · `\r\n` ทุกบรรทัด
1. `มุมมอง,<รายวันของเดือน YYYY-MM | รายเดือนของปี YYYY | รายปี>` 2. (month/year) `หมายเหตุ,รายเดือนและรายปีแสดงค่าเฉลี่ยต่อวัน` 3. บรรทัดว่าง 4. day: `ช่วง,สมาชิก,guest,รวม` · month/year: `ช่วง,สมาชิกเฉลี่ยต่อวัน,guest เฉลี่ยต่อวัน,รวมเฉลี่ยต่อวัน,จำนวนวันที่นับ` + แถวละช่อง (ข้าม future · ก่อนเริ่มนับ = ค่าว่าง)

### GET /admin/dashboard/export.csv (เพิ่มส่วน) · `dash.view`
ต่อจากแถว `เข้าสู่ระบบไม่สำเร็จ`: บรรทัดว่าง · `ลำดับการใช้ซิม,คน,จำนวน` · `เตรียมโค้ดหุ่น,<p>,<n>` · `เปิดซิม,…` · `บันทึกผล,…` · `หุ่นถึงเป้าครบ,…` แล้วจึงเป็นส่วนรายวันเดิม

### GET /admin/sim-usage?range=7d|30d|all&filter=&q=&page=&page_size= · `data.view`
- `filter` ∈ `''`, `started_no_save` (starts > 0, saves = 0), `saved_no_goal` (saves > 0, goals = 0) · `q` ค้นชื่อ ≤ 80 ตัว · `page_size` 10/20/30/50 ค่าเริ่มต้น 20
```json
{
  "range": "7d",
  "period": { "from": "2026-12-07", "to": "2026-12-13", "previous_from": "2026-11-30", "previous_to": "2026-12-06" },
  "steps": [ { "key": "build", "people": 6, "count": 10 }, { "key": "start", "people": 18, "count": 95 },
             { "key": "save", "people": 15, "count": 80 }, { "key": "goal", "people": 11, "count": 52 } ],
  "items": [ { "user_id": "u_8f2c", "display_name": "นก", "avatar_color": "#3b82f6", "builds": 2, "starts": 9, "saves": 0, "goals": 0, "last_at": "2026-12-13T04:20:00.000Z" } ],
  "total": 18, "page": 1, "page_size": 20
}
```
- `steps` = `sim_usage.steps` ของ dashboard ช่วงเดียวกัน (ไม่ขึ้นกับ filter/q) · items เรียง `last_at` ใหม่ → เก่า · ผู้ใช้ไม่พบ/`status='deleted'` → `display_name`, `avatar_color` null
- 400 `VALIDATION` (range/filter/page_size)

### GET /admin/audit, /admin/audit/export.csv (เพิ่ม) · `audit.view`
- `group` ∈ `important, security, users, system` (AND กับตัวกรองเดิม) · อื่น → 400 `VALIDATION` `กลุ่มไม่ถูกต้อง`
- items เพิ่ม `label` (ไทย, ไม่รู้จัก = `อื่น ๆ`) และ `group` (`security|users|system|null`)
- CSV header `id,at,actor,action,label,target_type,target_id,summary,ip` · ทุกบรรทัดผ่าน `csvLine` จบ `\r\n`

## ลองใช้แบบ guest และทัวร์คอนโซล (2026-12-13)

spec: `docs/superpowers/specs/2026-12-13-guest-trial-tour-design.md` · บทบาท `trial` ใน roles-permissions.md
guest ในส่วนนี้ = ผู้ทดลองใช้ (บทบาท `trial`) ไม่ใช่ผู้เยี่ยมชมที่ไม่ได้ล็อกอิน

### POST /auth/trial
perm: – · body ไม่อ่าน
- 201 (สร้างใหม่) / 200 (คุกกี้ guest เดิมยังใช้ได้ คืนอันเดิม ไม่นับซ้ำ):
  ```json
  { "user": null, "permissions": [], "trial": { "expires_at": "2026-12-13T10:00:00.000Z" } }
  ```
- 201 มี `Set-Cookie: trial=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200` (+ `; Secure` เมื่อ cookieSecure)
- อายุ 2 ชม. นับจากตอนสร้าง ไม่ต่ออายุ · session อยู่ในหน่วยความจำ backend (restart = หาย)
- สร้างสำเร็จ → `daily_visits.trials` +1 · ไม่เขียน audit

| status | code | เมื่อ |
|---|---|---|
| 409 | CONFLICT | ล็อกอินอยู่แล้ว |
| 429 | RATE_LIMITED | เกิน 5 ครั้ง/ชม./IP หรือ session guest พร้อมกันเกิน 1000 · มี `Retry-After` |
| 503 | MAINTENANCE | โหมดปิดปรับปรุง |

### DELETE /auth/trial
perm: – → 204 + `Set-Cookie: trial=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`

### GET /me (เพิ่มฟิลด์ `trial`)
```json
{ "user": null, "permissions": [], "trial": { "expires_at": "2026-12-13T10:00:00.000Z" } }
```
`trial` = null เมื่อล็อกอินแล้ว ไม่มีคุกกี้ guest หรือหมดอายุ · response อื่นที่คืน `{ user, permissions }` ไม่มีฟิลด์นี้ (หน้าเว็บถือว่า null)

### user object (เพิ่ม `tour_done_at`)
`tour_done_at`: ISO 8601 UTC \| null · null = ยังไม่เคยจบหรือข้ามทัวร์คอนโซล

### POST /me/tour/done
perm: login · body ไม่อ่าน · rate limit 20 ครั้ง/15 นาที/ผู้ใช้ · ไม่เขียน audit
- ตั้ง `tour_done_at` ครั้งแรกเท่านั้น (เรียกซ้ำไม่เปลี่ยนเวลา) → 200 `{ user, permissions }`
- errors: 401 `UNAUTHENTICATED` · 403 `TRIAL_NOT_ALLOWED` · 429 `RATE_LIMITED`

### guest เรียก endpoint ที่ต้องล็อกอินหรือมีสิทธิ์
**ทุก endpoint** ที่มี `requirePerm`/`requireLogin` (รวม `/sim/*` ทุกตัว, `/mission/*`, `/missions*`, `/telemetry/*`, `/me/*` ยกเว้น `GET /me`, `PATCH /me`, `/lessons/:id/progress`, `/admin/*`) → 403
```json
{ "error": { "code": "TRIAL_NOT_ALLOWED", "message": "โหมด guest ทำสิ่งนี้ไม่ได้ สมัครสมาชิกเพื่อใช้งานจริง" } }
```
- ไม่มีคุกกี้ guest และไม่ได้ล็อกอิน → 401 `UNAUTHENTICATED` เหมือนเดิม
- endpoint สาธารณะ (`/site`, `/lessons`, `/search`, `/contact`, `/consent`, `/announcements/active`) → guest = ผู้เยี่ยมชม
- `WS /ws/telemetry` → ปฏิเสธ 401 (ไม่มีคุกกี้ `sid`) · คอนโซลโหมด guest ไม่ต่อ WS

### guest สมัครหรือล็อกอิน
- `POST /auth/signup/complete` สำเร็จ หรือ Google callback ที่สร้างบัญชีใหม่ ขณะมีคุกกี้ guest ที่ใช้ได้ → `daily_visits.trial_signups` +1
- login/สมัคร/Google สำเร็จทุกแบบ → เพิกถอน session guest และส่ง `Set-Cookie: trial=; …; Max-Age=0` เพิ่ม (คุกกี้ `sid` ยังส่งตามเดิม)

### GET /admin/roles
`roles[].key` = `guest, trial, member, admin, owner` · `trial`: `count: null`, `permissions: []`
