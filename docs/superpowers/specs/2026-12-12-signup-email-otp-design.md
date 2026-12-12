# สมัครด้วยรหัสยืนยันทางอีเมล + ตั้งชื่อที่แสดงครั้งแรก (design)

วันที่ 12 ธ.ค. 2569 · ต่อจาก [`2026-12-12-auth-google-redesign-design.md`](2026-12-12-auth-google-redesign-design.md) (หน้า A2, Google sign-in, migration 004 รันบน Supabase จริงแล้ว)
ต้นแบบหน้าตา: [`docs/mockup/auth-a2.html`](../../mockup/auth-a2.html) · contract: `docs/api.md` ส่วน "สมัครด้วยอีเมล (2026-12-12 รอบ 2)" · `docs/data-model.md` ส่วน "migration 005"

## ทำไม

- ฟอร์มสมัครเดิมไม่ยืนยันอีเมล จึงต้องใช้กฎ b แบบแรง (ผูก Google แล้วลบรหัสผ่านเดิมและเตะทุก session) เพื่อกัน pre-account hijacking
- เมื่อพิสูจน์ได้ว่าผู้สมัครเป็นเจ้าของอีเมลจริง บัญชีใหม่จะผูก Google ได้โดยไม่เสียรหัสผ่าน
- หน้าสมัครสั้นลง (ไม่ถามชื่อตอนสมัคร) แล้วค่อยให้ตั้งชื่อตอนเข้าใช้ครั้งแรก

## เป้าหมาย (ผู้ใช้ตกลงแล้ว)

1. หน้า `/register` มี 2 ทาง: **สมัครด้วย Google** (flow เดิม) หรือ **อีเมล** · ไม่มีช่องชื่อที่แสดง
2. ทางอีเมล 3 ขั้นในหน้าเดียว
   - (ก) กรอกอีเมล → "ส่งรหัสยืนยัน"
   - (ข) กรอกรหัส 6 หลักจากอีเมล (อายุ 10 นาที, ผิดได้ 5 ครั้ง, ขอใหม่ได้หลัง 60 วินาที)
   - (ค) ตั้งรหัสผ่าน + ยืนยันรหัสผ่าน (ขั้นต่ำ 8) → สร้างบัญชีและเข้าสู่ระบบ
   - **บัญชียังไม่เกิดจนจบขั้น (ค)**
3. หลังสมัคร (ทั้ง Google และอีเมล) ต้องผ่านหน้า **"ตั้งชื่อที่แสดง"** ก่อนเข้าหน้าสมาชิกใดๆ
   - เติมค่าไว้ให้: ชื่อจาก Google หรือส่วนหน้า `@` ของอีเมล (ไม่ใช้อีเมลเต็ม)
   - 1–40 ตัวอักษร · บัญชีเดิมที่มีชื่อแล้วไม่เห็นหน้านี้ · แก้ชื่อภายหลังได้ที่ `/account`
4. ผู้เยี่ยมชม: ดูเว็บและบทเรียนสาธารณะได้ ใช้คอนโซลไม่ได้ (เป็นแบบนี้อยู่แล้ว ไม่ต้องแก้)
5. ส่งอีเมลผ่าน Gmail SMTP + App Password ด้วย `nodemailer` (ผู้ใช้อนุมัติ dependency นี้แล้ว)
6. บัญชีที่สมัครทางรหัสอีเมลถือว่ายืนยันอีเมลแล้ว → ผ่อนกฎ b ให้ **เก็บรหัสผ่านไว้** เมื่อผูก Google · บัญชีเก่ายังใช้กฎ b เดิม
7. กันการใช้ในทางที่ผิด: จำกัดต่อ IP และต่ออีเมล, เก็บรหัสแบบ hash, เทียบแบบ constant-time, ห้ามมีรหัสใน log/audit/URL

## ไม่ทำในรอบนี้

- ลืมรหัสผ่านทางอีเมล (ลิงก์ยังไปหน้า `/contact`), 2FA, CAPTCHA, "จำฉันไว้"
- ยืนยันอีเมลให้ **บัญชีเก่า** (ไม่มีปุ่ม "ยืนยันอีเมลของฉัน") · บัญชีเก่ายังใช้ได้ตามเดิม
- เปลี่ยนสิทธิ์ตามสถานะยืนยันอีเมล (`roles-permissions.md` กฎ 6 ยังไม่บังคับใช้ ห้ามดึงเข้ามา)
- ตั้งรหัสผ่านให้บัญชี Google, ยกเลิกการผูก Google, เปลี่ยนอีเมลของบัญชี
- ภาษา (`locale`) ใน `PATCH /me` · ส่งอีเมลผ่านผู้ให้บริการอื่น (SendGrid, SES ฯลฯ) · ลิงก์ในอีเมล
- รหัสเชิญ (ยังเลื่อนไว้ ห้ามลบโค้ด ตาราง `invites` และ `/admin/invites`)

## สิ่งที่ห้ามเกิด (ถึงทำงานได้ก็ถือว่าล้มเหลว)

- **รู้ได้ว่าอีเมลไหนมีบัญชี** จากคำตอบของ send-code / verify-code (รหัส HTTP, body, เวลา หรือพฤติกรรม lockout ต่างกัน)
- **รหัสหรือ token หลุด:** รหัส 6 หลัก, `signup_token`, `GMAIL_APP_PASSWORD` ไปโผล่ใน log, audit, URL, response (ยกเว้น `signup_token` ใน response ของ verify-code) หรือ localStorage
- **สร้างบัญชีโดยไม่พิสูจน์อีเมล** ผ่านทางใหม่ หรือได้บัญชีที่ `email_verified_at` ไม่ว่างโดยไม่ผ่านรหัส
- **ยิงอีเมลถล่มคนอื่น** (email bombing) หรือเกินโควตา Gmail ~500 ฉบับ/วัน
- **บัญชีเก่าที่ยังไม่ยืนยันอีเมล** ได้เก็บรหัสผ่านไว้ตอนผูก Google (ต้องใช้กฎ b เดิม)
- **ผู้ใช้เดิมเห็นหน้าตั้งชื่อ** หลัง migrate หรือหลังกู้คืนไฟล์สำรองเก่า
- เทสต่อเน็ตหรือส่งอีเมลจริง

## ข้อจำกัด

- backend ฟัง loopback และเข้าผ่าน Vite proxy เหมือนเดิม · ทุกเครื่องในทีมรัน backend ของตัวเองแต่อาจใช้ Supabase เดียวกัน
- ตัวนับ rate limit อยู่ในหน่วยความจำของ process (`createAuthRateLimit`) แยกต่อเครื่อง
- ฐานข้อมูลสองแบบ ต้องแก้ทั้ง SQLite และ Postgres · ห้ามแก้ migration 001–004
- dependency ใหม่ได้แค่ `nodemailer` (pin `10.6.6` ไม่มี dependency ย่อย, engines node ≥20)
- ไม่ตั้ง `GMAIL_USER`/`GMAIL_APP_PASSWORD` → เว็บใช้งานได้ปกติ แต่สมัครด้วยอีเมลไม่ได้ และหน้าเว็บบอกชัดเจน

## วิธีที่พิจารณา

**เก็บสถานะระหว่างขั้น (รหัส, จำนวนครั้ง, การยืนยัน)**

| วิธี | ข้อดี | ข้อเสีย |
|---|---|---|
| **1. ตารางใหม่ `email_signups` ในฐานข้อมูล** ✅ เลือก | อยู่รอดเมื่อ backend รีสตาร์ต (dev ใช้ `--watch`), นับครั้งผิดแบบ atomic ด้วย `UPDATE … WHERE attempts < 5`, ใช้ transaction เดียวกับการสร้างบัญชี | ต้องมี migration และตารางเพิ่ม 1 ตาราง |
| 2. Map ในหน่วยความจำ (แบบ rate limit) | ไม่มี migration | รีสตาร์ตแล้วรหัสหาย ตัวนับครั้งผิดรีเซ็ตเมื่อรีสตาร์ต ต้องเขียนกลไกหมดอายุเอง |
| 3. cookie เซ็นด้วย HMAC (stateless) | ไม่มีตาราง | ต้องมี secret ใหม่, นับครั้งผิดไม่ได้จริง (ส่ง cookie เก่าซ้ำได้) |

**ทำเครื่องหมาย "ยังไม่ได้ตั้งชื่อ"**

| วิธี | ข้อดี | ข้อเสีย |
|---|---|---|
| **1. `users.needs_display_name INTEGER NOT NULL DEFAULT 0`** ✅ เลือก | แถวเดิมและไฟล์สำรองเก่าได้ 0 เอง (ไม่เห็นหน้าตั้งชื่อ), `display_name` ยังเป็น NOT NULL | เพิ่ม 1 คอลัมน์ |
| 2. `display_name` เป็น null ได้ | ไม่มีคอลัมน์เพิ่ม | ต้อง rebuild `users` ใน SQLite อีกรอบ และทุกจุดที่แสดงชื่อต้องรับ null |
| 3. `display_name_confirmed_at` (null = ยังไม่ตั้ง) | มีเวลา | แถวเดิมต้อง backfill และไฟล์สำรองเก่าจะได้ null → ผู้ใช้เดิมเห็นหน้าตั้งชื่อ |

**ไม่ให้รู้ว่าอีเมลมีบัญชีหรือไม่ (send-code)**

| วิธี | ข้อดี | ข้อเสีย |
|---|---|---|
| **1. ตอบเหมือนกันทุกกรณี + ส่งอีเมลแจ้ง "มีบัญชีแล้ว" แทนรหัส** ✅ เลือก | API ไม่บอกอะไร เวลาใกล้เคียงกันเพราะส่งอีเมลทั้งสองทาง เจ้าของอีเมลตัวจริงรู้ว่าต้องไปล็อกอิน | ผู้ใช้ที่ลืมว่ามีบัญชีต้องเปิดอีเมลถึงจะรู้ |
| 2. ตอบ 409 ทันที (แบบ `/auth/register` เดิม) | ง่าย | เป็นช่องไล่เช็กอีเมล |

## การตัดสินใจหลัก

### ไม่เปิดเผยว่าอีเมลมีบัญชี (การตัดสินใจของ architect ตามที่ lead ให้ตัดสิน)

- `send-code` ตอบ `200` body เดียวกันเสมอเมื่อผ่าน rate limit และรูปแบบอีเมลถูก ไม่ว่าอีเมลนั้นจะมีบัญชีหรือไม่ (รวมบัญชี deleted, suspended, Google-only)
- **ไม่มีบัญชี** → ส่งอีเมล "รหัสยืนยัน" ที่มีรหัส 6 หลัก
- **มีบัญชีแล้ว** → ส่งอีเมล "อีเมลนี้มีบัญชีแล้ว" (ไม่มีรหัส) และยังสร้างแถว `email_signups` ด้วยรหัสสุ่มที่ไม่ส่งให้ใคร (แถวหลอก)
  - ทำให้ cooldown 60 วินาที, `INVALID_CODE`, `attempts_left` และการล็อกหลัง 5 ครั้ง **เหมือนกันทุกประการ**
- `verify-code` ไม่มีทางรู้ความต่าง เพราะทั้งสองกรณีมีแถวและเทียบ hash เหมือนกัน
- จุดเดียวที่บอกว่ามีบัญชีคือ `complete` → `409 EMAIL_TAKEN` ซึ่งต้องมี `signup_token` (ต้องพิสูจน์ความเป็นเจ้าของอีเมลก่อน) จึงไม่ใช่ช่องไล่เช็ก
- ฝั่ง `/auth/register` เดิมยังตอบ "อีเมลนี้มีบัญชีแล้ว" อยู่ → ดูคำถามข้อ 1 ด้านล่าง

### รหัสและ token

- รหัส: `crypto.randomInt(0, 1000000)` เติม 0 ข้างหน้าให้ครบ 6 หลัก
- เก็บด้วย `hashPassword` (scrypt + salt ต่อแถว) ที่มีอยู่แล้ว และเทียบด้วย `verifyPassword` (`timingSafeEqual`)
  - เหตุผล: รหัสมีแค่ 10^6 แบบ ถ้าใช้ sha256 ธรรมดา ฐานข้อมูลหลุดแล้วไล่ได้ในเสี้ยววินาที · scrypt ทำให้ต้องใช้หลายชั่วโมง ซึ่งนานกว่าอายุรหัส 10 นาที
- นับครั้งผิดแบบ "จองก่อนเทียบ": `UPDATE email_signups SET attempts = attempts + 1 WHERE email = ? AND attempts < 5 AND expires_at > ?` ถ้า `changes = 0` คือหมดอายุหรือครบ 5 ครั้งแล้ว จึงยิงพร้อมกันหลายคำขอก็ไม่เกิน 5
- ขอรหัสใหม่ (resend) = สร้างรหัสใหม่, `attempts = 0`, ล้างการยืนยันและ token เดิม · จำกัด 5 ครั้ง/ชม./อีเมล จึงเดารหัสได้ไม่เกิน 25 ครั้ง/ชม.
- เมื่อรหัสถูก: ออก `signup_token` = `randomBytes(32).toString('base64url')` เก็บแค่ `sha256` hex ใน `token_hash` อายุ **30 นาที** ใช้ครั้งเดียว (การตัดสินใจของ architect: ให้เวลาคิดรหัสผ่านพอ)
- `signup_token` อยู่ใน state ของ React เท่านั้น ห้ามเก็บใน URL, localStorage หรือ sessionStorage · รีเฟรชหน้า = เริ่มขั้น (ก) ใหม่
- **อีเมลของบัญชีที่สมัครทางนี้เก็บเป็นตัวพิมพ์เล็ก** (`trim().toLowerCase()`) เพราะแถว `email_signups` ใช้อีเมลตัวเล็กเป็น key (การตัดสินใจของ architect)

### การยืนยันอีเมลและกฎ b ใหม่

- เพิ่ม `users.email_verified_at TEXT` (null = ยังไม่ยืนยัน) · แถวเดิมทั้งหมดเป็น null (ไม่ backfill)
- ตั้งค่าเป็นเวลาปัจจุบันเมื่อ
  - สร้างบัญชีผ่าน `complete` (รหัสอีเมล)
  - สร้างบัญชีผ่าน Google (Google ยืนยันอีเมลแล้ว เพราะเราปฏิเสธ `email_verified !== true` อยู่แล้ว) *(การตัดสินใจของ architect)*
  - ผูก Google เข้าบัญชีเก่าที่ยังไม่ยืนยัน (หลังผูก อีเมลได้รับการยืนยันโดย Google แล้ว) *(การตัดสินใจของ architect)*
- `npm run create-owner` ไม่ตั้งค่านี้ (ไม่ได้พิสูจน์อีเมล)
- กฎ b ใหม่ (อีเมลตรง, `google_sub` เป็น null, บัญชี active):
  - `email_verified_at` **ไม่ว่าง** → ผูก `google_sub` **เก็บรหัสผ่านไว้ ไม่เตะ session** · audit `auth.google_link` ข้อความ "เก็บรหัสผ่านไว้"
  - `email_verified_at` **ว่าง** → เหมือนเดิม: ลบรหัสผ่าน, revoke ทุก session และตั้ง `email_verified_at`

### หน้าตั้งชื่อที่แสดง

- `users.needs_display_name` = 1 สำหรับบัญชีที่สร้างใหม่ทั้งทาง Google และอีเมล · แถวเดิม = 0
- `display_name` ยังเก็บค่าเริ่มต้นไว้เสมอ (ชื่อ Google หรือส่วนหน้า `@` ตัดที่ 40 code point) หน้าเว็บใช้ค่านี้เติมช่อง
- `PATCH /me { display_name }` บันทึกชื่อและตั้ง `needs_display_name = 0`
- **บังคับที่หน้าเว็บเท่านั้น** (`RequirePerm` พาไป `/welcome`) ไม่บล็อก API · ชื่อที่แสดงไม่ใช่เรื่องสิทธิ์ และหน้าเว็บคือทางเดียวที่ผู้ใช้ทั่วไปใช้ *(การตัดสินใจของ architect)*
- กฎตรวจชื่อ (ใช้ทั้ง `PATCH /me` และ validator ร่วม): `trim()` แล้วยาว 1–40 **code point**, ไม่มีอักขระควบคุม `[\u0000-\u001f\u007f]`

### ส่งอีเมล

- `backend/src/mail/mailer.js`: `createGmailMailer(config.mail)` คืน `null` เมื่อไม่ได้ตั้งค่า ไม่อย่างนั้นคืน `{ send({ to, subject, text, html }) }`
  - nodemailer transport: `host: 'smtp.gmail.com'`, `port: 465`, `secure: true`, `auth: { user, pass }`
  - `connectionTimeout: 10000`, `greetingTimeout: 10000`, `socketTimeout: 15000`
  - from เป็น object `{ name: fromName, address: user }` (กัน header injection; ตัด `\r\n` ออกจาก `fromName`)
- ฉีดเข้า `createApp({ mailer })` · เทสใช้ mailer ปลอมที่เก็บข้อความไว้ในอาเรย์ ไม่ต่อเน็ต
- ค่าตั้ง (lead กำหนด ผู้ใช้กำลังใส่ใน `backend/.env`)
  - `GMAIL_USER`: อีเมล Gmail ผู้ส่ง
  - `GMAIL_APP_PASSWORD`: App Password 16 ตัว **ตัดช่องว่างออกตอนอ่าน**
  - `MAIL_FROM_NAME`: ชื่อผู้ส่ง ไม่บังคับ ค่าเริ่มต้น `mBot2 Maze Ops`
  - "ตั้งค่าแล้ว" เมื่อมีทั้ง `GMAIL_USER` และ `GMAIL_APP_PASSWORD` (หลัง trim/ตัดช่องว่างแล้วไม่ว่าง)
- ตอนเปิด backend พิมพ์ `ส่งอีเมล: เปิด` หรือ `ส่งอีเมล: ปิด` เท่านั้น ห้ามพิมพ์อีเมลหรือรหัส
- ส่งไม่สำเร็จ → log แค่ `error.code || error.name` (เช่น `EAUTH`) ห้าม log message เพราะอาจมีที่อยู่อีเมล
- เนื้อหาอีเมลภาษาไทย ไม่มีลิงก์ (กันถูกมองเป็น phishing และไม่ต้องรู้ URL สาธารณะ) ข้อความตายตัวอยู่ใน `docs/api.md`

## API contract (สรุป รายละเอียดเต็มใน `docs/api.md`)

| method | path | perm | สรุป |
|---|---|---|---|
| POST | /auth/signup/send-code | – | `{ email }` → 200 `{ email, expires_in_s: 600, resend_after_s: 60 }` |
| POST | /auth/signup/verify-code | – | `{ email, code }` → 200 `{ signup_token, expires_at }` |
| POST | /auth/signup/complete | – | `{ signup_token, password }` → 201 `{ user, permissions }` + `Set-Cookie: sid` |
| PATCH | /me | login | `{ display_name }` → 200 `{ user, permissions }` |
| GET | /site | – | เพิ่ม `email_signup: boolean` |
| GET | /me ฯลฯ | – | user object เพิ่ม `email_verified`, `needs_display_name` |

- error ใหม่: `EMAIL_NOT_CONFIGURED` (503), `EMAIL_SEND_FAILED` (502), `RESEND_TOO_SOON` (429), `INVALID_CODE` (400), `CODE_EXPIRED` (400), `CODE_ATTEMPTS_EXCEEDED` (400), `SIGNUP_TOKEN_INVALID` (400), `EMAIL_TAKEN` (409)
- ทั้งหมดอยู่ใต้ `/auth/*` จึงผ่านโหมดปิดปรับปรุงได้ · `PATCH /me` อยู่ใน auth router (mount ก่อน maintenance gate) เหมือน `/me/password`
- ไม่มี list endpoint ใหม่ จึงไม่มี pagination
- ไม่มีข้อมูลจาก ROS หรือ WebSocket ในงานนี้

## ข้อมูล (รายละเอียดเต็มใน `docs/data-model.md`)

| ตาราง | เปลี่ยน | ใครเขียน | ใครอ่าน |
|---|---|---|---|
| `users.email_verified_at` | เพิ่ม `TEXT` null ได้ | `complete`, Google (สร้าง/ผูก) | กฎ b ของ Google, `publicUser` (`email_verified`) |
| `users.needs_display_name` | เพิ่ม `INTEGER NOT NULL DEFAULT 0 CHECK (IN (0,1))` | สร้างบัญชีใหม่ (1), `PATCH /me` (0) | `publicUser` |
| `email_signups` | ตารางใหม่ (ชั่วคราว) | send-code, verify-code, complete | verify-code, complete |

- Postgres: `backend/migrations/postgres/005_email_signup.sql` ใหม่ · SQLite: `schema.sql` + `additions.users` ใน `db/index.js`
- `assertSchemaCurrent` ตรวจคอลัมน์ของ 005 ด้วย
- `email_signups` **ไม่อยู่ในไฟล์สำรอง** (ข้อมูลชั่วคราวอายุไม่เกิน 24 ชม.) · `LEGACY_COLUMN_DEFAULTS.users` เพิ่ม `email_verified_at: null`, `needs_display_name: 0`

## โครงไฟล์

**backend** (route → service → repo)

| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `migrations/postgres/005_email_signup.sql` | migration | ใหม่ |
| `src/db/schema.sql`, `src/db/index.js` | repo | คอลัมน์ใหม่ + ตาราง `email_signups` |
| `src/db/postgres.js` | repo | `assertSchemaCurrent` ตรวจ 005 |
| `src/system/backups.js` | service | `LEGACY_COLUMN_DEFAULTS.users` |
| `src/config/security.js` | config | `mail: { user, password, fromName }` |
| `src/mail/mailer.js` | service (ใหม่) | `createGmailMailer` |
| `src/auth/signupMail.js` | service (ใหม่) | ข้อความอีเมลสองแบบ |
| `src/auth/signups.js` | repo (ใหม่) | อ่าน/เขียน `email_signups` |
| `src/auth/signupRoutes.js` | route (ใหม่) | 3 endpoint ของการสมัครทางอีเมล |
| `src/auth/users.js` | repo | `publicUser`, `createUser` (ฟิลด์ใหม่), `linkGoogleSub`, `validateDisplayName`, `updateDisplayName` |
| `src/auth/googleAccounts.js` | service | กฎ b ใหม่, บัญชีใหม่ `needs_display_name = 1` |
| `src/auth/googleRoutes.js` | route | ข้อความ audit ตามกฎ b |
| `src/auth/routes.js` | route | `PATCH /me`, mount signup router, `/auth/register` (ตามคำถามข้อ 1) |
| `src/app.js`, `src/index.js` | composition | ฉีด `mailer`, `/site.email_signup` |
| `package.json`, `package-lock.json`, `.env.example` | config | `nodemailer` 10.6.6, ตัวแปร `GMAIL_*` |
| `docs/EMAIL_SETUP.md`, `docs/README.md` | docs | วิธีสร้าง App Password |

**frontend** (ui → features → pages → layouts, lib ใช้ได้ทุกชั้น)

| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `src/lib/auth.jsx` | lib | เอา `register` ออก, เพิ่ม `completeSignup`, `saveProfile` |
| `src/lib/useSite.js` | lib | `SITE_DEFAULTS.email_signup = false` |
| `src/features/auth/validate.js` | features | `validateEmail`, `validateCode`, `validatePasswordPair`, `validateDisplayName` |
| `src/features/auth/CodeInput.jsx` | features (ใหม่) | ช่องรหัส 6 หลัก |
| `src/features/auth/EmailSignup.jsx` | features (ใหม่) | ขั้น ก/ข/ค |
| `src/features/auth/DisplayNameForm.jsx` | features (ใหม่) | ฟอร์มชื่อ ใช้ทั้ง `/welcome` และ `/account` |
| `src/pages/Auth.jsx` | pages | `Register` ใหม่, `Welcome` ใหม่, `Account` ใหม่ |
| `src/layouts/guards.jsx` | layouts | `RequirePerm` พาไป `/welcome` เมื่อ `needs_display_name` |
| `src/main.jsx` | root | route `welcome` ข้าง `login`/`register` |
| `src/styles/*.css` | styles | สไตล์ช่องรหัสและตัวบอกขั้น จาก token เท่านั้น |

## สถานะของหน้าจอ

**`/register`**

| สถานะ | แสดง |
|---|---|
| โหลด `/site` ยังไม่เสร็จ | ใช้ค่าเริ่มต้น (`email_signup: false`, `google_login: false`) → ข้อความ "ตอนนี้สมัครด้วยอีเมลไม่ได้" ชั่วครู่ แล้วเปลี่ยนเมื่อโหลดเสร็จ (เหมือนปุ่ม Google เดิม) |
| ปิดรับสมัคร | หน้า "ปิดรับสมัครชั่วคราว" เดิม |
| ล็อกอินอยู่แล้ว | `Navigate` ไป `/console` (guard จะพาไป `/welcome` ถ้ายังไม่ตั้งชื่อ) |
| `email_signup = false` | ไม่มีฟอร์มอีเมล · Notice สีฟ้า "ตอนนี้สมัครด้วยอีเมลไม่ได้ เพราะเว็บยังไม่ได้ตั้งค่าการส่งอีเมล" + "สมัครด้วย Google แทน" ถ้ามีปุ่ม Google หรือ "ติดต่อผู้ดูแล" (ลิงก์ `/contact`) ถ้าไม่มี |
| ขั้น ก | ปุ่ม Google → "หรือใช้อีเมล" (เฉพาะเมื่อมีทั้งสองทาง) → ช่องอีเมล → ปุ่ม "ส่งรหัสยืนยัน" |
| ขั้น ข | "ส่งรหัส 6 หลักไปที่ `<อีเมล>` แล้ว รหัสใช้ได้ 10 นาที" → ช่องรหัส → "ยืนยันรหัส" → "ส่งรหัสอีกครั้ง" (ปิดพร้อมนับถอยหลัง "ส่งอีกครั้งได้ใน N วินาที") → ลิงก์ "เปลี่ยนอีเมล" (กลับขั้น ก) · ไม่มีปุ่ม Google |
| ขั้น ค | "ยืนยันอีเมลแล้ว" + อีเมล → รหัสผ่าน (แถบความแข็งแรง) → ยืนยันรหัสผ่าน → "สร้างบัญชี" → ข้อความยอมรับข้อตกลงเดิม |
| กำลังส่ง | ปุ่มขึ้น loading (`ส่งรหัส…`, `กำลังตรวจรหัส…`, `กำลังสร้างบัญชี…`) และกดซ้ำไม่ได้ |
| error ของช่อง | ใต้ช่องนั้น (`fields.email`, `fields.code`, `fields.password`) · `INVALID_CODE` แสดงใต้ช่องรหัส |
| error อื่น | Notice สีแดงบนฟอร์ม ใช้ `message` จาก API · `CODE_EXPIRED` / `CODE_ATTEMPTS_EXCEEDED` แสดงพร้อมเปิดปุ่ม "ส่งรหัสอีกครั้ง" (ถ้าพ้น cooldown) · `SIGNUP_TOKEN_INVALID` กลับขั้น ก พร้อม Notice · `EMAIL_TAKEN` Notice + ลิงก์ "ไปหน้าเข้าสู่ระบบ" |
| 429 | นับถอยหลังจาก `Retry-After` ("ลองใหม่ได้ใน N วินาที") เหมือนหน้าล็อกอิน |
| backend ไม่ตอบ | Notice ข้อความ `NETWORK` เดิมของ `api.js` |

ตัวบอกขั้น: ข้อความเล็ก "ขั้นที่ 1 จาก 3 · กรอกอีเมล" / "ขั้นที่ 2 จาก 3 · ใส่รหัสยืนยัน" / "ขั้นที่ 3 จาก 3 · ตั้งรหัสผ่าน" · เปลี่ยนขั้นแล้วโฟกัสช่องแรกของขั้นนั้น

**`/welcome` (ตั้งชื่อที่แสดง)** ใช้ `AuthShell` แบบเดียวกับหน้าสมัคร

| สถานะ | แสดง |
|---|---|
| กำลังโหลด `/me` | Skeleton เดิมของ guard |
| ไม่ได้ล็อกอิน | `Navigate` ไป `/login` |
| `needs_display_name = false` | `Navigate` ไป `safeNextPath(state.from, false)` |
| ปกติ | หัวข้อ "ตั้งชื่อที่แสดง" + "ชื่อนี้จะแสดงในคอนโซลและประวัติภารกิจ เปลี่ยนได้ภายหลังที่หน้าบัญชี" → ช่อง "ชื่อที่แสดง" (เติม `user.display_name`, maxLength 40, ตัวนับ N/40) → ปุ่ม "บันทึกและเริ่มใช้งาน" |
| error | ใต้ช่อง (`fields.display_name`) หรือ Notice สีแดง |
| สำเร็จ | อัปเดต user ใน context แล้วไป `safeNextPath(state.from, false)` |

**`/account`**: ส่วน "ข้อมูลบัญชี" (อีเมลอ่านอย่างเดียว + ฟอร์มชื่อที่แสดง ปุ่ม "บันทึกชื่อ" → toast "บันทึกชื่อแล้ว") แล้วตามด้วยส่วนรหัสผ่านเดิม (บัญชี Google-only เห็น Notice เดิมแทนฟอร์มรหัสผ่าน)

**ไม่มีสิทธิ์ / ROS ไม่เชื่อม**: ไม่เกี่ยวกับงานนี้ (หน้าทั้งหมดไม่ใช้ ROS)

## ความปลอดภัย

- **สิทธิ์**: endpoint สมัครเป็นสาธารณะ (–) · `PATCH /me` ต้องล็อกอิน (`requireLogin`) แก้ได้เฉพาะบัญชีตัวเอง
- **ตรวจ input**: อีเมล `EMAIL_RE` ยาว ≤254 · รหัสตรง `^[0-9]{6}$` หลังตัดช่องว่าง (รูปแบบผิดไม่นับเป็นครั้งผิด) · `signup_token` เป็น string ยาว 20–100 · รหัสผ่าน 8–1024 · ชื่อ 1–40 code point ไม่มีอักขระควบคุม · ฟิลด์อื่นใน body ไม่สนใจ
- **rate limit** (ต่อ process, fixed window, key เป็น sha256 ตามของเดิม)

  | scope | key | จำนวน | ช่วง |
  |---|---|---|---|
  | `signup-send-ip` | IP | 10 | 1 ชม. |
  | `signup-send-email` | อีเมลตัวเล็ก | 5 | 1 ชม. |
  | `signup-send-all` | `'all'` | 300 | 24 ชม. (กันเกินโควตา Gmail) |
  | cooldown ต่ออีเมล | แถว `email_signups.sent_at` | 1 | 60 วินาที → `RESEND_TOO_SOON` |
  | `signup-verify-ip` | IP | 30 | 15 นาที |
  | `signup-verify-email` | อีเมลตัวเล็ก | 15 | 15 นาที |
  | ครั้งผิดต่อรหัส | แถว `email_signups.attempts` | 5 | ต่อรหัส |
  | `signup-complete-ip` | IP | 10 | 1 ชม. |
  | `profile-user` | user id | 20 | 15 นาที |

- **audit**
  - `user.register` "สมัครสมาชิก <ชื่อ> (อีเมล)" เมื่อ `complete` สำเร็จ
  - `user.profile` "ตั้งชื่อที่แสดงเป็น <ชื่อ>" + before/after `{ display_name }` เมื่อ `PATCH /me` สำเร็จ
  - `auth.google_link` ข้อความแยกตามกฎ b (ดู api.md)
  - **ไม่เขียน audit** ที่ send-code และ verify-code: ยังไม่มีบัญชี, audit_log ลบไม่ได้ ถ้าเขียนจะให้คนนอกเติม audit ได้ไม่จำกัด และจะเก็บอีเมลของคนที่ไม่ได้เป็นสมาชิกไว้ ≥1 ปี (ขัด PDPA) · rate limit คุมแทน
- **ความลับ**: `GMAIL_APP_PASSWORD` อ่านใน `config/security.js` และส่งให้ nodemailer เท่านั้น · รหัส 6 หลักอยู่ในเนื้ออีเมลเท่านั้น (ไม่อยู่ในหัวเรื่อง) · `signup_token` อยู่แค่ใน response ของ verify-code และ body ของ complete
- **PDPA**: แถว `email_signups` ถูกลบเมื่อสมัครสำเร็จ และแถวที่ `sent_at` เก่ากว่า 24 ชม. ถูกลบทุกครั้งที่มี send-code · ไม่เก็บ IP ในตารางนี้ · อัปเดตหน้า `/privacy` ไม่อยู่ในรอบนี้ (ดูความเสี่ยง)
- **กฎความปลอดภัยของหุ่น**: งานนี้ไม่แตะ launch, `/cmd_vel`, shell หรือ ROS · nodemailer ไม่เรียก shell (ใช้ SMTP transport เท่านั้น ห้ามใช้ `sendmail` transport)

## เกณฑ์ว่าเสร็จ

1. `cd backend && npm test` ผ่าน (ฐาน: 167 tests, pass 166, skip 1) และมีเทสใหม่ครอบ
   - send-code ตอบ body/status เดียวกันสำหรับอีเมลใหม่และอีเมลที่มีบัญชี (active, deleted, Google-only) และ mailer ปลอมได้ข้อความต่างชนิดกัน
   - แถวหลอก: ใส่รหัสผิด 5 ครั้งได้ลำดับ error เดียวกับอีเมลใหม่
   - รหัสถูก → token → complete → 201, cookie `sid`, `email_verified = true`, `needs_display_name = true`, `display_name` = ส่วนหน้า `@`, แถว `email_signups` หายไป
   - รหัสหมดอายุ (ฉีดเวลา), ครบ 5 ครั้ง, cooldown 60 วินาที, resend รีเซ็ตครั้งผิด, token ใช้ซ้ำไม่ได้, token หมดอายุ
   - ไม่มี mailer → 503 `EMAIL_NOT_CONFIGURED` · mailer โยน error → 502 และ cooldown ไม่ค้าง
   - ปิดรับสมัคร → 403 ทั้ง send-code และ complete
   - รหัส, token และ app password ไม่อยู่ใน audit_log, response อื่น หรือ `console.*` (ดัก console ในเทส)
   - กฎ b: บัญชียืนยันแล้ว → เก็บรหัสผ่าน + session เดิมยังใช้ได้ · บัญชีเก่า → ลบรหัสผ่าน + เตะ session + `email_verified_at` ถูกตั้ง
   - Google สร้างบัญชีใหม่ → `needs_display_name = 1`, `email_verified_at` ไม่ว่าง, prefill ชื่อ Google
   - `PATCH /me`: 401 เมื่อไม่ล็อกอิน, ชื่อว่าง/41 code point/มีอักขระควบคุม → 400, สำเร็จ → `needs_display_name = false` + audit
   - SQLite เก่า (ก่อน 005) เปิดแล้วได้คอลัมน์ใหม่ และผู้ใช้เดิม `needs_display_name = 0` · ไฟล์สำรองก่อน 005 กู้คืนได้
2. Postgres: `test/postgres.test.js` รัน 005 สองครั้งได้ (idempotent) และ `assertSchemaCurrent` ล้มเมื่อยังไม่มีคอลัมน์ของ 005
3. `cd frontend && npm run check` ผ่าน: lint 0 error, warning ไม่เกิน 39
4. Vitest: validator ใหม่, `CodeInput` (รับเฉพาะตัวเลข, วางรหัสที่มีช่องว่างแล้วได้ 6 หลัก), `RequirePerm` พาไป `/welcome`, ขั้นของ `EmailSignup` (mock api)
5. Playwright (desktop + 360px) ไม่มี scroll แนวนอน
   - สมัครครบ 3 ขั้น (mock) → `/welcome` เติมชื่อไว้ → บันทึก → `/console`
   - `email_signup: false` → เห็นข้อความและไม่มีช่องอีเมล
   - รหัสยืนยันไม่ตรงแล้วไม่ส่ง `complete`
   - ผู้ใช้ `needs_display_name: true` เปิด `/console/history` → ไป `/welcome` → บันทึก → กลับ `/console/history`
   - ผู้ใช้เดิม (`needs_display_name: false`) ไม่เห็น `/welcome`
6. [lead] migration 005 บน Supabase จริงหลัง QA PASS พร้อม backup + fingerprint ผู้ใช้เดิมเท่าเดิม
7. [ผู้ใช้ + lead] ทดสอบส่งอีเมลจริง 1 รอบหลังใส่ค่าใน `.env`

## คำถามที่ผู้ใช้ต้องตัดสิน

> **ตัดสินแล้ว 2026-12-12: ทาง C** ปิด `POST /auth/register` ถาวร ทุกคำขอตอบ 410 `EMAIL_SIGNUP_REQUIRED` (ไม่ดู `invite`) ตาราง `invites` และหน้าแอดมินรหัสเชิญยังอยู่ไม่ลบ เรื่องรหัสเชิญจะออกแบบใหม่ทีหลัง

1. **`POST /auth/register` เดิม** (สมัครด้วยชื่อ + อีเมล + รหัสผ่าน โดยไม่ยืนยันอีเมล)
   - หน้าเว็บจะไม่เรียกแล้ว แต่ถ้ายังเปิดอยู่ คนนอกยัง (1) สร้างบัญชีที่ไม่ยืนยันอีเมลด้วยอีเมลของคนอื่นได้ ทำให้เจ้าของอีเมลตัวจริงสมัครทางรหัสอีเมลไม่ได้ (ได้อีเมล "มีบัญชีแล้ว" แต่ไม่รู้รหัสผ่าน) และ (2) ใช้ไล่เช็กว่าอีเมลไหนมีบัญชี
   - ทาง A: คงไว้เหมือนเดิม · ง่ายสุด แต่ช่องโหว่ทั้งสองยังอยู่
   - **ทาง B (แนะนำ)**: รับเฉพาะคำขอที่มี `invite` ที่ใช้ได้ (เก็บ branch รหัสเชิญไว้ตามที่ตกลงรอบก่อน) · ไม่มี `invite` → `410 EMAIL_SIGNUP_REQUIRED` "สมัครด้วยรหัสยืนยันทางอีเมลที่หน้าสมัครสมาชิก" ก่อนตรวจอีเมลซ้ำ · ปิดช่องโหว่ทั้งสองโดยไม่ลบโค้ดรหัสเชิญ
   - ทาง C: ตอบ 410 ทุกคำขอ · ปิดหมด แต่รหัสเชิญใช้ไม่ได้อีก ขัดกับที่ตกลงว่าเก็บไว้ใช้ในอนาคต
   - plan แยกเรื่องนี้เป็น Task 4 ที่รอคำตอบ งานอื่นทำได้เลย

## ความเสี่ยง

- **Gmail**: โควตา ~500 ฉบับ/วัน, อีเมลอาจไปอยู่ในสแปมในช่วงแรก, ถ้าเปลี่ยนรหัสผ่านบัญชี Google App Password จะใช้ไม่ได้ทันที (`EAUTH` → 502) · Workspace บางแห่งปิด App Password
- **rate limit อยู่ในหน่วยความจำต่อเครื่อง** ถ้าหลายเครื่องใช้ Supabase เดียวกัน ขีดจำกัดต่ออีเมลจะคูณตามจำนวนเครื่อง แต่ cooldown 60 วินาทีและครั้งผิด 5 ครั้งอยู่ในฐานข้อมูลจึงยังใช้ร่วมกัน
- **นโยบายความเป็นส่วนตัว** ยังไม่พูดถึงการเก็บอีเมลชั่วคราวเพื่อส่งรหัส ควรแก้ข้อความหน้า `/privacy` ในรอบเนื้อหาถัดไป
- **ผู้ใช้กดรีเฟรชระหว่างขั้น** ต้องเริ่มใหม่และอาจติด cooldown 60 วินาที (ตั้งใจ แลกกับการไม่เก็บ token ใน storage)
- **อีเมลตัวพิมพ์ใหญ่**: บัญชีทางอีเมลเก็บตัวเล็ก บัญชีเก่าเก็บตามที่พิมพ์ · ค้นหาไม่สนตัวพิมพ์อยู่แล้วจึงไม่กระทบการล็อกอิน
