# สมัครด้วยรหัสอีเมล + ตั้งชื่อที่แสดงครั้งแรก: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** สมัครสมาชิกด้วยอีเมลที่พิสูจน์ความเป็นเจ้าของด้วยรหัส 6 หลัก (หรือ Google) แล้วให้ทุกบัญชีใหม่ตั้งชื่อที่แสดงก่อนเข้าหน้าสมาชิก และผ่อนกฎ b สำหรับบัญชีที่ยืนยันอีเมลแล้ว

**Architecture:** backend เพิ่ม 3 endpoint ใต้ `/auth/signup/*` เก็บสถานะชั่วคราวในตาราง `email_signups` (migration 005) และส่งอีเมลผ่าน `mailer` ที่ฉีดเข้า `createApp` (ของจริงใช้ nodemailer + Gmail, เทสใช้ของปลอม)
`users` เพิ่ม `email_verified_at` และ `needs_display_name` · `PATCH /me` ตั้งชื่อ
หน้าเว็บ `/register` เป็น 3 ขั้นในหน้าเดียว และ `RequirePerm` พาบัญชีที่ยังไม่ตั้งชื่อไป `/welcome`

**Tech Stack:** Express 5, `node:crypto`, `node:sqlite`, `pg`, **`nodemailer` 10.6.6 (ใหม่ ผู้ใช้อนุมัติแล้ว)** · React 19, react-router 7, Vitest, Playwright

**Spec:** `docs/superpowers/specs/2026-12-12-signup-email-otp-design.md`
**Contract (source of truth):** `docs/api.md` ส่วน "สมัครด้วยอีเมล + ตั้งชื่อที่แสดง (2026-12-12 รอบ 2)" และกฎ b1/b2 ในส่วน "บัญชีและ Google" · `docs/data-model.md` ส่วน "migration 005"

## Global Constraints

- dependency ใหม่ได้แค่ `nodemailer` pin `"10.6.6"` ใน `backend/package.json` · frontend ไม่มี dependency ใหม่
- ใช้ nodemailer แบบ SMTP transport เท่านั้น (`smtp.gmail.com`, 465, `secure: true`) ห้าม `sendmail`/`stream` transport
- ค่าตั้ง: `GMAIL_USER`, `GMAIL_APP_PASSWORD` (ตัดช่องว่างทั้งหมด), `MAIL_FROM_NAME` (ค่าเริ่มต้น `mBot2 Maze Ops`) · เปิดเมื่อมีทั้งสองตัวแรก
- รหัส 6 หลัก, `signup_token` และ `GMAIL_APP_PASSWORD` ห้ามอยู่ใน log, audit, URL หรือ storage ของเบราว์เซอร์ · รหัสอยู่ในเนื้ออีเมลเท่านั้น (ไม่อยู่ในหัวเรื่อง)
- รหัสอายุ 600 วินาที · ผิดได้ 5 ครั้ง · cooldown 60 วินาที · token อายุ 30 นาที ใช้ครั้งเดียว · แถวเก่ากว่า 24 ชม. ถูกลบ
- send-code ตอบ 200 body เดียวกันไม่ว่าอีเมลมีบัญชีหรือไม่ (แถวหลอก + อีเมลแจ้ง "มีบัญชีแล้ว")
- ชื่อที่แสดง: trim แล้ว 1–40 code point ไม่มี `[\u0000-\u001f\u007f]`
- รหัสผ่าน 8–1024 ตัว
- ห้ามแก้ migration 001–004 · migration ใหม่ `backend/migrations/postgres/005_email_signup.sql` ตามที่เขียนใน data-model.md ทุกบรรทัด
- ห้ามลบโค้ดรหัสเชิญ, ตาราง `invites` และ `/admin/invites`
- เทสห้ามต่อเน็ตหรือส่งอีเมลจริง
- frontend: token ใน `styles/tokens.css` เท่านั้น, ทั้งธีมมืดและสว่าง, 360px/768px/desktop, lint 0 error และ warning ≤ 39
- ข้อความ UI/เอกสารภาษาไทย · ชื่อไฟล์/ตัวแปรภาษาอังกฤษ
- ห้าม commit · ห้ามอ่าน `backend/.env` (ขั้น [lead] ใช้ `node --env-file` โดยไม่พิมพ์ค่า)

## Review Focus

1. **ไล่เช็กอีเมลจากพฤติกรรม lockout/cooldown:** อีเมลที่มีบัญชีต้องได้ลำดับ `INVALID_CODE` (attempts_left 4,3,2,1) → `CODE_ATTEMPTS_EXCEEDED` และ `RESEND_TOO_SOON` เหมือนอีเมลใหม่ทุกประการ → เทสใน Task 3
2. **ยิง verify-code พร้อมกัน 10 คำขอ** ต้องมีไม่เกิน 5 คำขอที่ถูกเทียบรหัส (ที่เหลือได้ `CODE_ATTEMPTS_EXCEEDED`) → เทสใน Task 3
3. **ส่งอีเมลล้มแล้ว cooldown ค้าง:** mailer โยน error → 502 แล้วกดส่งใหม่ทันทีต้องได้ 200 ไม่ใช่ `RESEND_TOO_SOON` → เทสใน Task 3
4. **ไฟล์สำรอง/ฐาน SQLite ก่อน 005:** ผู้ใช้เดิมต้องได้ `needs_display_name: false` (ไม่โดนพาไป `/welcome`) → เทสใน Task 1
5. **ผู้ใช้รีเฟรชหรือกด back ระหว่างขั้น:** ต้องกลับขั้น ก ไม่พัง และ `signup_token` ไม่อยู่ใน `localStorage`/`sessionStorage`/URL → เทสใน Task 7 (Vitest) และ Task 9 (E2E ตรวจ storage)

---

## กลุ่มงานขนาน

```
กลุ่ม A (ขนานกันทั้งหมด)
  backend-builder:  Task 1 ─┬─► Task 3 ─► Task 4
                    Task 2 ─┘            (Task 5 รอผู้ใช้ตอบคำถามข้อ 1 ใน spec ทำหลัง Task 4)
  ui-builder:       Task 6 ─► Task 7 ┐
                            └► Task 8 ┴─► Task 9
  ผู้ใช้:            Task 12 ขั้น 1–5 (สร้าง App Password ใส่ .env) ทำได้ทันทีหลัง Task 2 เขียน EMAIL_SETUP.md
กลุ่ม B   qa-reviewer: Task 10 (หลังกลุ่ม A)
กลุ่ม C   lead:        Task 11 (หลัง Task 10 PASS)
กลุ่ม D   ผู้ใช้ + lead: Task 12 ขั้น 6 (ทดสอบอีเมลจริง หลัง Task 11)
```
- Task 1 กับ Task 2 ไม่แตะไฟล์เดียวกัน (Task 2 แตะ `app.js`, `index.js`, `config/`, `mail/`; Task 1 แตะ `db/`, `users.js`, `backups.js`)
- Task 7 กับ Task 8 แตะ `pages/Auth.jsx` ทั้งคู่ ถ้าทำขนานให้ Task 7 แก้เฉพาะ `Register` และ Task 8 แก้เฉพาะ `Account` + เพิ่ม `Welcome`
- backend กับ ui ไม่ต้องคุยกัน ยึด `docs/api.md` · ต้องเปลี่ยน contract → หยุดแล้วรายงาน architect

คำสั่งพื้นฐาน (source nvm ทุกครั้ง):
```bash
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
cd /home/serford/mbot2_web/backend && npm test      # ก่อนเริ่ม: tests 167, pass 166, skipped 1
cd /home/serford/mbot2_web/frontend && npm run check
```

---

### Task 1 [backend-builder]: migration 005, คอลัมน์ใหม่, repo ของ users

**Files:**
- Create: `backend/migrations/postgres/005_email_signup.sql` (คัดจาก data-model.md ตรงตัว)
- Modify: `backend/src/db/schema.sql`, `backend/src/db/index.js`, `backend/src/db/postgres.js`, `backend/src/system/backups.js`, `backend/src/auth/users.js`
- Test: `backend/test/db.test.js`, `backend/test/backup-migrations.test.js`, `backend/test/postgres.test.js`, `backend/test/auth.test.js`

**Interfaces (Produces):**
- `createUser(db, { email, displayName, password = null, googleSub = null, role = 'member', isOwner = false, emailVerifiedAt = null, needsDisplayName = false })` → user row
- `publicUser(user)` เพิ่ม `email_verified: user.email_verified_at != null`, `needs_display_name: Number(user.needs_display_name) === 1`
- `validateDisplayName(value) → string | null` คืนชื่อหลัง trim เมื่อผ่าน ไม่อย่างนั้น null
- `emailLocalPart(email) → string` ส่วนหน้า `@` ตัดที่ 40 code point
- `updateDisplayName(db, userId, name) → user row` (ตั้ง `needs_display_name = 0`)
- `linkGoogleSub(db, userId, sub, { keepPassword }) → boolean` ตาม SQL b1/b2 ใน api.md (b2 ตั้ง `email_verified_at = nowIso()`)
- `assertSchemaCurrent(db)` ตรวจ 004 แล้ว 005 ตามข้อความใน data-model.md

- [ ] **Step 1: เขียนเทสที่ล้ม**
  - `db.test.js` › `legacy SQLite users get email_verified_at and needs_display_name = 0`: สร้างไฟล์ SQLite ด้วยนิยาม users แบบหลัง 004 (ไม่มีคอลัมน์ใหม่) ใส่ 1 แถว แล้ว `openDb(path)` → `PRAGMA table_info(users)` มีทั้งสองคอลัมน์, แถวเดิม `needs_display_name === 0`, `email_verified_at === null`, และมีตาราง `email_signups`
  - `db.test.js` › `pre-004 database rebuild also gets 005 columns`: ใช้ fixture เดิมของเทส legacy rebuild แล้วตรวจคอลัมน์ใหม่เพิ่ม
  - `db.test.js` › `email_signups attempts is limited to 0..5`: `UPDATE … SET attempts = 6` ต้อง throw
  - `db.test.js` › `assertSchemaCurrent reports migration 005`: db ปลอม `kind: 'postgres'` ที่ `query` คืนแถวสำหรับ `google_sub` แต่ไม่คืนสำหรับ `needs_display_name` → reject ด้วยข้อความที่มี `migration 005`
  - `backup-migrations.test.js` › `pre-005 backup restores with needs_display_name 0`: snapshot ที่ `users.columns` ไม่มีสองคอลัมน์ใหม่ → กู้แล้วแถวได้ `needs_display_name = 0`, `email_verified_at = null`
  - `auth.test.js` › `publicUser exposes email_verified and needs_display_name`: ผู้ใช้จาก `makeUser` → `/me` ได้ `email_verified: false`, `needs_display_name: false` · `createUser({ …, emailVerifiedAt: '2026-12-12T00:00:00.000Z', needsDisplayName: true })` → `true`, `true`
  - `auth.test.js` › `validateDisplayName`: `'  นก  '` → `'นก'` · `''`, `'   '`, `'a\u0007'`, 41 × `'ก'` → `null` · 40 × `'😀'` → ผ่าน (40 code point)
  - `postgres.test.js` (ข้ามเมื่อไม่มี `MBOT2_TEST_DATABASE_URL`): หลังรันทุก migration → รัน `005_email_signup.sql` ซ้ำอีกครั้งไม่ error · `assertSchemaCurrent` ผ่าน · ผู้ใช้ที่สร้างก่อนหน้า `needs_display_name = 0`
- [ ] **Step 2: รัน** `npm test` → เทสใหม่ล้ม
- [ ] **Step 3: แก้ตามไฟล์ด้านบน** ตาม data-model.md ส่วน migration 005 ทุกข้อ (`schema.sql`, `additions.users`, `LEGACY_COLUMN_DEFAULTS.users`, `assertSchemaCurrent`) และฟังก์ชันใน Interfaces
- [ ] **Step 4: รัน** `npm test` → ผ่านทั้งหมด จำนวน fail = 0

### Task 2 [backend-builder]: ค่าตั้ง, mailer, nodemailer, `/site.email_signup`, EMAIL_SETUP.md

**Files:**
- Create: `backend/src/mail/mailer.js`, `docs/EMAIL_SETUP.md`
- Modify: `backend/src/config/security.js`, `backend/src/app.js`, `backend/src/index.js`, `backend/package.json`, `backend/package-lock.json`, `backend/.env.example`, `docs/README.md`
- Test: `backend/test/mail.test.js` (ใหม่), `backend/test/security.test.js`, `backend/test/helpers.js`

**Interfaces (Produces):**
- `readConfig(env).mail → { user: string, password: string, fromName: string }` (ค่าว่างเมื่อไม่ตั้ง)
- `createGmailMailer(mail, { createTransport = nodemailer.createTransport } = {}) → null | { send({ to, subject, text, html }): Promise<void> }`
- `createApp({ …, mailer = null })` → ส่งต่อให้ `createAuthRouter(db, { …, mailer })` · `/site` เพิ่ม `email_signup: Boolean(mailer)`
- `helpers.js`: `fakeMailer({ fail = false } = {}) → { sent: Array<{to, subject, text, html}>, send }` (fail = โยน `Object.assign(new Error('x'), { code: 'EAUTH' })`) และ `codeFrom(message) → string` อ่านด้วย `/รหัสยืนยันของคุณคือ (\d{6})/`

- [ ] **Step 1: ติดตั้ง** `cd backend && npm install nodemailer@10.6.6 --save-exact` → `package.json` มี `"nodemailer": "10.6.6"` และไม่มี dependency อื่นเปลี่ยน (`git diff package.json`)
- [ ] **Step 2: เขียนเทสที่ล้ม**
  - `security.test.js` › `mail config`: `readConfig({})`.mail → `{ user: '', password: '', fromName: 'mBot2 Maze Ops' }` · `GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop'` → `'abcdefghijklmnop'` · `MAIL_FROM_NAME: 'ทีม\r\nBcc: x'` → ไม่มี `\r` และ `\n`
  - `mail.test.js` › `not configured returns null`: user หรือ password ว่าง → `null`
  - `mail.test.js` › `uses Gmail SMTP over TLS`: `createTransport` ปลอมเก็บ options → `host: 'smtp.gmail.com'`, `port: 465`, `secure: true`, `auth: { user, pass }`, timeout ตาม spec · `send({ to, subject, text, html })` เรียก `sendMail` ด้วย `from: { name: fromName, address: user }`
  - `mail.test.js` › `send rejects when transport fails` และไม่มี `console.*` ที่พิมพ์ password (ดัก `console.error`/`console.log` แล้วค้นหา password ในข้อความ)
  - `security.test.js` หรือ `api.test.js` › `/site reports email_signup`: `startTestApp({ mailer: fakeMailer() })` → `true` · ไม่ส่ง → `false`
- [ ] **Step 3: implement** ตาม Interfaces และ api.md ส่วน "ค่าตั้ง"
  - `index.js`: `const mailer = createGmailMailer(config.mail); console.log('ส่งอีเมล: ' + (mailer ? 'เปิด' : 'ปิด'));` แล้วส่ง `mailer` เข้า `createApp`
  - `.env.example` ต่อท้าย:
    ```
    # Email sign-up codes via Gmail (optional). Leave empty to disable email sign-up. Setup: docs/EMAIL_SETUP.md
    # Never commit or share the app password.
    GMAIL_USER=
    GMAIL_APP_PASSWORD=
    # MAIL_FROM_NAME=mBot2 Maze Ops
    ```
- [ ] **Step 4: เขียน `docs/EMAIL_SETUP.md`** (ภาษาไทย) ให้มีหัวข้อและขั้นตอนตามนี้ครบ
  1. ใช้บัญชี Gmail ของทีม (แนะนำสร้างบัญชีแยก ไม่ใช้บัญชีส่วนตัว) · บัญชี Workspace บางแห่งผู้ดูแลปิด App Password ไว้
  2. เปิด 2-Step Verification ที่ `https://myaccount.google.com/security` (ไม่เปิด = ไม่มีเมนู App Password)
  3. ไปที่ `https://myaccount.google.com/apppasswords` ตั้งชื่อแอป `mBot2 Maze Ops` → Create → คัดลอกรหัส 16 ตัว (Google แสดงครั้งเดียว)
  4. เปิด `backend/.env` ของเครื่องตัวเอง ใส่ `GMAIL_USER=<อีเมล Gmail>`, `GMAIL_APP_PASSWORD=<รหัส 16 ตัว มีช่องว่างได้>`, (ไม่บังคับ) `MAIL_FROM_NAME=mBot2 Maze Ops`
  5. รีสตาร์ต backend → ต้องเห็น `ส่งอีเมล: เปิด` · หน้า `/register` มีช่องอีเมล
  6. ทดสอบ: สมัครด้วยอีเมลของตัวเอง → ได้อีเมล "รหัสยืนยันการสมัครสมาชิก" (ดูในสแปมด้วยถ้าไม่เจอ)
  7. ปัญหาที่พบบ่อย: `EAUTH`/535 = รหัสผิดหรือ 2-Step ยังไม่เปิด · เปลี่ยนรหัสผ่านบัญชี Google แล้ว App Password ถูกยกเลิก ต้องสร้างใหม่ · โควตา Gmail ประมาณ 500 ฉบับ/วัน (เว็บจำกัดไว้ 300 ฉบับ/วัน/เครื่อง)
  8. ความปลอดภัย: ห้าม commit `.env`, ห้ามส่งรหัสทางแชทสาธารณะ, ถ้าหลุดให้ลบที่หน้า App passwords แล้วสร้างใหม่
  - เพิ่มลิงก์ `EMAIL_SETUP.md` ใน `docs/README.md` ข้าง `GOOGLE_SETUP.md`
- [ ] **Step 5: รัน** `npm test` → ผ่าน

### Task 3 [backend-builder]: 3 endpoint ของการสมัครด้วยอีเมล

**Files:**
- Create: `backend/src/auth/signups.js` (repo), `backend/src/auth/signupMail.js` (service), `backend/src/auth/signupRoutes.js` (route)
- Modify: `backend/src/auth/routes.js` (mount `createSignupRouter` และส่ง `rateLimit`, `mailer`, `meta`)
- Test: `backend/test/signup.test.js` (ใหม่)

**Interfaces:**
- Consumes: Task 1 `createUser`, `emailLocalPart`, `publicUser` · Task 2 `mailer.send`, `fakeMailer`, `codeFrom`
- Produces:
  - `signups.js`: `findSignup(db, email)`, `upsertSignup(db, { email, codeHash, sentAt, expiresAt })`, `reserveAttempt(db, email, nowIso) → number` (คืน `changes`), `markVerified(db, email, { tokenHash, verifiedAt, tokenExpiresAt })`, `findSignupByToken(db, tokenHash)`, `deleteSignupByToken(db, tokenHash) → number`, `deleteSignup(db, email, sentAt)`, `deleteStaleSignups(db, beforeIso)`
  - `signupMail.js`: `codeMail({ site, code }) → { subject, text, html }`, `existingAccountMail({ site }) → { subject, text, html }` ข้อความตาม api.md ตรงตัว · `site` ถูก escape ใน html
  - `signupRoutes.js`: `createSignupRouter(db, { mailer, rateLimit, sessionDays, cookieSecure })`

- [ ] **Step 1: เขียนเทสที่ล้ม** (`fixture` = `startTestApp({ mailer: fakeMailer() })`)
  - `full email sign-up creates a verified account that must pick a name`: send-code `Nok@Example.com` → 200 `{ email: 'nok@example.com', expires_in_s: 600, resend_after_s: 60 }` → verify ด้วย `codeFrom(mailer.sent[0])` → 200 มี `signup_token` และ `expires_at` → complete `{ signup_token, password: 'maze-runner-8' }` → 201, มี cookie `sid`, `user.email === 'nok@example.com'`, `display_name === 'nok'`, `email_verified === true`, `needs_display_name === true`, `has_password === true` · แถว `email_signups` ไม่เหลือ · audit มี `user.register` summary ลงท้าย `(อีเมล)` · login ด้วยรหัสผ่านนั้นได้ 200
  - `send-code does not reveal existing accounts`: สร้างผู้ใช้ active, deleted (`status='deleted'`) และ Google-only · ทุกอีเมลได้ status และ body เดียวกับอีเมลใหม่ (`deepEqual` หลังแทน `email`) · mailer ได้หัวเรื่อง `มีคนขอสมัครสมาชิก …` และ `text` ไม่มีเลข 6 หลัก · แถว `email_signups` มีอยู่และคอลัมน์ครบเหมือนแถวปกติ
  - `existing-account row fails exactly like a new one`: ทั้งอีเมลใหม่และอีเมลที่มีบัญชี ส่ง `000000` (ถ้าบังเอิญถูกสำหรับอีเมลใหม่ให้ใช้รหัสอื่นที่ไม่ใช่รหัสจริง) 5 ครั้ง → ได้ `INVALID_CODE` attempts_left 4,3,2,1 แล้ว `CODE_ATTEMPTS_EXCEEDED` · ครั้งที่ 6 ด้วยรหัสจริงของอีเมลใหม่ก็ยังได้ `CODE_ATTEMPTS_EXCEEDED`
  - `parallel verify attempts never exceed five`: `Promise.all` 10 คำขอรหัสผิด → นับ `INVALID_CODE` + `CODE_ATTEMPTS_EXCEEDED` จากการเทียบ ≤ 5 ครั้ง (ตรวจ `attempts` ในฐาน = 5) และไม่มี 500
  - `resend cooldown and reset`: send ซ้ำทันที → 429 `RESEND_TOO_SOON`, `retry_after_s` 1–60, header `Retry-After` · `UPDATE email_signups SET sent_at = <61 วินาทีก่อน>` → send ได้ 200, รหัสใหม่ใน mailer, `attempts = 0`, รหัสเก่าใช้ไม่ได้ (`INVALID_CODE`)
  - `expired code`: `UPDATE … SET expires_at = <อดีต>` → `CODE_EXPIRED` · อีเมลที่ไม่เคยขอ → `CODE_EXPIRED`
  - `bad code format does not consume attempts`: `'12a456'`, `'12345'` → 400 `VALIDATION` `fields.code` · `attempts` ยัง 0 · `' 048 213 '` (มีช่องว่าง) รูปแบบผ่าน
  - `token is single use and expires`: complete สำเร็จแล้วใช้ token ซ้ำ → `SIGNUP_TOKEN_INVALID` · token ที่ `token_expires_at` อดีต → `SIGNUP_TOKEN_INVALID` · token `'x'` → `SIGNUP_TOKEN_INVALID`
  - `email taken between verify and complete`: verify แล้ว `createUser` อีเมลเดียวกัน → complete → 409 `EMAIL_TAKEN` และแถวถูกลบ
  - `mail failure does not leave a cooldown`: `fakeMailer({ fail: true })` → 502 `EMAIL_SEND_FAILED` · ไม่มีแถว · เปลี่ยนเป็น mailer ปกติ (สร้าง app ใหม่บน db เดิม) → send ได้ 200 ทันที
  - `email sign-up not configured`: ไม่ส่ง mailer → send-code 503 `EMAIL_NOT_CONFIGURED`
  - `registration closed`: `setSettings(db, { registration: 'closed' })` → send-code และ complete ได้ 403 `REGISTRATION_CLOSED`
  - `rate limits`: send-code อีเมลเดียวกันจาก IP เดียว (เลื่อน `sent_at` ทุกครั้ง) ครั้งที่ 6 → 429 `RATE_LIMITED`
  - `secrets never leak`: ดัก `console.log/error/warn` ตลอดเทส full flow · ข้อความ console, ทุกแถว `audit_log` (JSON) และ response ของ complete ต้องไม่มีรหัส 6 หลักและ `signup_token` · `email_signups.code_hash` ขึ้นต้น `scrypt$` และ `token_hash` เป็น hex 64 ตัว
  - `stale rows are purged`: แทรกแถว `sent_at` เก่า 25 ชม. → send-code อีเมลอื่น → แถวเก่าหาย
- [ ] **Step 2: รัน** `node --test test/signup.test.js` → ล้ม
- [ ] **Step 3: implement** ตามลำดับการตรวจใน api.md ทุกตาราง
  - รหัส `String(randomInt(0, 1000000)).padStart(6, '0')` · hash ด้วย `hashPassword` · เทียบด้วย `verifyPassword` · ไม่มีแถวให้เทียบกับ dummy hash ที่สร้างครั้งเดียวต่อ router
  - token `randomBytes(32).toString('base64url')` · `createHash('sha256').update(token).digest('hex')`
  - complete: ตรวจ token แล้วทำข้อ 5–6 ใน `transaction(db, …)` เดียว · จับ unique violation (`SQLITE_CONSTRAINT*` หรือ `23505`) → 409 `EMAIL_TAKEN`
  - error พิเศษ (`retry_after_s`, `attempts_left`) ใช้ `error.extra` แบบ `suspendedError` หรือตอบ JSON ตรงตามรูปใน api.md
- [ ] **Step 4: รัน** `npm test` → ผ่านทั้งหมด

### Task 4 [backend-builder]: `PATCH /me` และกฎ Google ใหม่

**Files:**
- Modify: `backend/src/auth/routes.js`, `backend/src/auth/googleAccounts.js`, `backend/src/auth/googleRoutes.js`
- Test: `backend/test/profile.test.js` (ใหม่), `backend/test/google.test.js`, `backend/test/qa-auth-google.test.js` (แก้เฉพาะเทสที่ assert กฎ b เดิมกับบัญชีที่ตอนนี้ยืนยันแล้ว ถ้ามี)

**Interfaces:**
- Consumes: Task 1 `validateDisplayName`, `updateDisplayName`, `linkGoogleSub(db, id, sub, { keepPassword })`, `createUser({ emailVerifiedAt, needsDisplayName })`
- Produces: `resolveGoogleAccount` คืน `{ user, created, linked, keptPassword }`

- [ ] **Step 1: เขียนเทสที่ล้ม**
  - `profile.test.js` › `PATCH /me requires login` → 401
  - `profile.test.js` › `PATCH /me validates the name`: `''`, `'   '`, 41 × `'ก'`, `'a\nb'`, `123` → 400 `fields.display_name = 'ใส่ชื่อที่แสดง 1–40 ตัวอักษร'`
  - `profile.test.js` › `PATCH /me saves the name and clears the flag`: ผู้ใช้ `needsDisplayName: true` → `{ display_name: '  นกน้อย ' }` → 200 `user.display_name === 'นกน้อย'`, `needs_display_name === false` · `/me` ตรงกัน · audit `user.profile` มี before/after `display_name` · ฟิลด์อื่น เช่น `role: 'admin'` ใน body ไม่มีผล
  - `profile.test.js` › `PATCH /me works in maintenance mode` (ตั้ง `maintenance: true`) → 200
  - `google.test.js` › `new Google account must pick a name and is verified`: สมัครผ่าน Google → `/me` ได้ `needs_display_name: true`, `email_verified: true`, `display_name: 'New Person'`
  - `google.test.js` › `linking a verified account keeps its password and sessions`: `createUser({ email: 'new@example.com', …, emailVerifiedAt: nowIso() })` + login เก็บ client A → Google callback → `password_hash` ไม่เปลี่ยน, client A `/me` ยังได้ user, login ด้วยรหัสผ่านเดิมได้ 200, audit summary `ผูกบัญชี Google เข้ากับบัญชีเดิม (อีเมลยืนยันแล้ว เก็บรหัสผ่านไว้)`
  - `google.test.js` › `linking a legacy unverified account still drops the password`: (เทสเดิมของกฎ b) เพิ่ม assert `email_verified_at` ไม่ว่างหลังผูก และ `needs_display_name` ยังเป็น 0
- [ ] **Step 2: รัน** → ล้ม
- [ ] **Step 3: implement**
  - `PATCH /me` ใน `createAuthRouter` (อยู่ก่อน maintenance gate อยู่แล้ว) ใช้ `requireLogin`, rate limit `['profile-user', req.user.id, 20, 900000]`, audit `user.profile`
  - `googleAccounts.js`: b1 เมื่อ `byEmail.email_verified_at != null` (ไม่ revoke session) · b2 เดิม · บัญชีใหม่ `emailVerifiedAt: nowIso(), needsDisplayName: true`
  - `googleRoutes.js`: summary ของ `auth.google_link` เลือกตาม `keptPassword`
- [ ] **Step 4: รัน** `npm test` → ผ่านทั้งหมด

### Task 5 [backend-builder]: ปิด `/auth/register` เดิม (ผู้ใช้เลือกทาง C 2026-12-12)

**Files:** Modify `backend/src/auth/routes.js` · Test `backend/test/auth.test.js`

  - [ ] เทสที่ล้ม: `register is retired` → `POST /auth/register` ทุกแบบ (มี/ไม่มี `invite`, อีเมลซ้ำ, body ว่าง) → 410 `{ error: { code: 'EMAIL_SIGNUP_REQUIRED', message: 'สมัครด้วยรหัสยืนยันทางอีเมลที่หน้าสมัครสมาชิก' } }` และต้องไม่บอกว่าอีเมลซ้ำ
  - [ ] implement: route ตอบ 410 ทันทีหลัง rate limit (ไม่อ่าน body) · ห้ามลบตาราง/โค้ดแอดมินของ `invites` · แก้เทสเดิมทุกตัวที่สมัครผ่าน `/auth/register` ให้ใช้ `createUser`/`makeUser` แทน
- [ ] รัน `npm test` → ผ่าน

### Task 6 [ui-builder]: lib, validator, ช่องรหัส

**Files:**
- Create: `frontend/src/features/auth/CodeInput.jsx`, `frontend/src/features/auth/CodeInput.test.jsx`
- Modify: `frontend/src/lib/auth.jsx`, `frontend/src/lib/useSite.js`, `frontend/src/features/auth/validate.js`, `frontend/src/features/auth/validate.test.js`

**Interfaces (Produces):**
- `useAuth()` เพิ่ม `completeSignup({ signup_token, password }) → user` (POST `/auth/signup/complete`) และ `saveProfile({ display_name }) → user` (PATCH `/me`) ทั้งคู่ `update(me)` · **ลบ `register`**
- `SITE_DEFAULTS.email_signup = false`
- `validate.js`: `validateEmail(email) → { email? }`, `normalizeCode(text) → string` (เก็บเฉพาะ `0-9` ไม่เกิน 6 ตัว), `validateCode(code) → { code? }` (`'ใส่รหัส 6 หลัก'`), `validatePasswordPair({ password, confirm }) → { password?, confirm? }` (ข้อความเดิมของ `validateRegister`), `validateDisplayName(name) → { display_name? }` (`'ใส่ชื่อที่แสดง 1–40 ตัวอักษร'`, นับ code point, ห้ามอักขระควบคุม) · ลบ `validateRegister`
- `CodeInput({ id, value, onChange(code: string), error, disabled })`: `TextInput` label "รหัสยืนยัน 6 หลัก", `inputMode="numeric"`, `autoComplete="one-time-code"`, `pattern="[0-9]*"`, ผ่าน `normalizeCode` ก่อนเรียก `onChange`

- [ ] **Step 1: เขียนเทสที่ล้ม**
  - `validate.test.js`: `normalizeCode(' 04-82 13x9')` → `'048213'` · `validateCode('12345')` มี error · `validatePasswordPair({ password: 'abcdefgh', confirm: 'abcdefgx' }).confirm === 'รหัสผ่านทั้งสองช่องไม่ตรงกัน'` · `validateDisplayName('ก'.repeat(41))` มี error · `validateDisplayName('😀'.repeat(40))` ไม่มี error · `validateDisplayName('a\u0007')` มี error
  - `CodeInput.test.jsx`: พิมพ์ `'12ab34'` → `onChange` ได้ `'1234'` · วาง `'048 213'` → `'048213'` · มี `autocomplete="one-time-code"`
- [ ] **Step 2: รัน** `npx vitest run src/features/auth` → ล้ม
- [ ] **Step 3: implement** ตาม Interfaces · แก้ `Auth.test.jsx` ที่อ้าง `register` ให้ไม่พัง (เทสเก่าของหน้าสมัครจะถูกแทนใน Task 7)
- [ ] **Step 4: รัน** `npm run check` → ผ่าน, warning ≤ 39

### Task 7 [ui-builder]: หน้า `/register` 3 ขั้น

**Files:**
- Create: `frontend/src/features/auth/EmailSignup.jsx`, `frontend/src/features/auth/EmailSignup.test.jsx`
- Modify: `frontend/src/pages/Auth.jsx` (เฉพาะ `Register`), `frontend/src/pages/Auth.test.jsx`, `frontend/src/styles/layouts.css` หรือ `components.css` (+ `tokens.css` ถ้าต้องมี token ใหม่ ทั้งสองธีม)

**Interfaces:**
- Consumes: Task 6 ทั้งหมด, `GoogleButton`, `AuthShell`, `PasswordStrength`, `api`
- Produces: `EmailSignup({ onDone(user) })` จัดการขั้น ก/ข/ค เอง

- [ ] **Step 1: เขียนเทสที่ล้ม** (`EmailSignup.test.jsx`, mock `api` และ `useAuth`)
  - `step 1 sends the code`: กรอก `Nok@Example.com` กด "ส่งรหัสยืนยัน" → `api('/auth/signup/send-code', { method: 'POST', body: { email: 'Nok@Example.com' } })` · เห็น "ขั้นที่ 2 จาก 3" และ `nok@example.com` (จากคำตอบ)
  - `invalid email is not sent`: `'ford@'` → ไม่เรียก api, error ใต้ช่อง
  - `resend is disabled for 60 seconds` (fake timers): ปุ่ม "ส่งรหัสอีกครั้ง" disabled และแสดง "ส่งอีกครั้งได้ใน 60 วินาที" → เลื่อน 60 วิ → enabled
  - `wrong code shows attempts left`: api reject `INVALID_CODE` + `fields.code` → ข้อความใต้ช่องรหัส
  - `CODE_ATTEMPTS_EXCEEDED shows notice and keeps resend`: Notice สีแดง
  - `password step blocks mismatched confirm`: ขั้น 3 กรอกไม่ตรง → ไม่เรียก `completeSignup`
  - `complete calls onDone`: ตรงกัน → `completeSignup({ signup_token: 'tok-…', password })` → `onDone` ถูกเรียก
  - `SIGNUP_TOKEN_INVALID returns to step 1` พร้อม Notice
  - `token never touches storage`: หลังขั้น 2 `localStorage.length === 0`, `sessionStorage.length === 0` และ `window.location.href` ไม่มี token
  - `Auth.test.jsx`: `/register` ที่ `email_signup: false` + `google_login: true` → ไม่มีช่องอีเมล, เห็น "ตอนนี้สมัครด้วยอีเมลไม่ได้" และปุ่ม "สมัครด้วย Google" · ไม่มีช่อง "ชื่อที่แสดง" ในหน้าสมัครทุกกรณี
- [ ] **Step 2: รัน** → ล้ม
- [ ] **Step 3: implement** ตามตาราง "สถานะของหน้าจอ › /register" ใน spec
  - `Register`: `onDone` → `navigate('/welcome', { replace: true, state: { from: '/console' } })`
  - เปลี่ยนขั้นแล้วโฟกัสช่องแรกของขั้นนั้น · ปุ่ม loading และกันกดซ้ำ · 429 นับถอยหลังจาก `err.retryAfter`
  - สไตล์ตาม `docs/mockup/auth-a2.html` (ช่อง `.field`, ปุ่มหลัก) · ช่องรหัสใช้ฟอนต์ mono ตัวห่าง (token) · ไม่มี hex ใหม่ใน JSX
- [ ] **Step 4: รัน** `npm run check` → ผ่าน, warning ≤ 39

### Task 8 [ui-builder]: `/welcome`, guard, `/account`

**Files:**
- Create: `frontend/src/features/auth/DisplayNameForm.jsx`, `frontend/src/layouts/guards.test.jsx`
- Modify: `frontend/src/pages/Auth.jsx` (เพิ่ม `Welcome`, แก้ `Account`), `frontend/src/layouts/guards.jsx`, `frontend/src/main.jsx`, `frontend/src/pages/Auth.test.jsx`

**Interfaces:**
- Consumes: Task 6 `saveProfile`, `validateDisplayName`, `safeNextPath`
- Produces: `DisplayNameForm({ initial, submitLabel, onSaved(user) })` (ช่องชื่อ + ตัวนับ N/40 + error) · route `/welcome` → `Welcome`

- [ ] **Step 1: เขียนเทสที่ล้ม**
  - `guards.test.jsx` › `member without a name is sent to /welcome`: user `needs_display_name: true` เปิด `/console/history?x=1` → อยู่ที่ `/welcome` และ `state.from === '/console/history?x=1'`
  - `guards.test.jsx` › `existing member is not redirected`: `needs_display_name: false` → เห็นหน้าเดิม
  - `Auth.test.jsx` › `welcome prefills and saves`: ช่องมีค่า `user.display_name` → กดบันทึก → `saveProfile({ display_name: 'nok' })` → ไป `from`
  - `Auth.test.jsx` › `welcome redirects away when name already set` และ `welcome requires login` (→ `/login`)
  - `Auth.test.jsx` › `account edits the display name`: `/account` มีฟอร์มชื่อ → บันทึก → toast "บันทึกชื่อแล้ว" · บัญชี `has_password: false` ยังเห็นฟอร์มชื่อและ Notice Google เดิม
- [ ] **Step 2: รัน** → ล้ม
- [ ] **Step 3: implement** ตามตาราง "สถานะของหน้าจอ › /welcome และ /account" ใน spec
  - `RequirePerm`: หลังเช็ก `!user` → ถ้า `user.needs_display_name` → `<Navigate to="/welcome" replace state={{ from }} />`
  - `main.jsx`: `<Route path="welcome" element={<Welcome />} />` ข้าง `login`/`register` (นอก `PublicLayout`) · `MaintenanceGate` ไม่ต้องยกเว้น `/welcome`
- [ ] **Step 4: รัน** `npm run check` → ผ่าน, warning ≤ 39

### Task 9 [ui-builder]: E2E

**Files:** Modify `frontend/e2e/auth.spec.js` (แทน mock `/auth/register` ด้วย `/auth/signup/*` และ `PATCH /me`), `frontend/e2e/auth-tablet.spec.js` ถ้าอ้างหน้าสมัครเดิม

- [ ] **Step 1: เขียนเทส** (mock `/api/v1/**` เอง, `site` มี `email_signup: true` เป็นค่าเริ่มต้น)
  - `email sign-up reaches the console after naming`: กรอกอีเมล → รหัส `048213` → รหัสผ่านคู่ตรง → อยู่ที่ `/welcome` ช่องชื่อ = `nok` → บันทึก → URL `/console…` · ตรวจ `localStorage`/`sessionStorage` ไม่มีค่าที่มี `tok-` และ URL ไม่เคยมี token (`page.on('framenavigated')`)
  - `mismatched confirm does not call complete`: นับ request `/auth/signup/complete` = 0
  - `email sign-up disabled message`: `email_signup: false`
  - `unnamed member is sent to welcome and back`: `/me` คืน `needs_display_name: true` → เปิด `/console/history` → `/welcome` → บันทึก (mock PATCH คืน `false`) → `/console/history`
  - `existing member never sees welcome`
  - `no horizontal scroll` บน `/register` ทั้ง 3 ขั้นและ `/welcome`
- [ ] **Step 2: รัน** `npm run test:e2e` → ผ่านทั้ง `desktop` และ `mobile-360`

### Task 10 [qa-reviewer]: ตรวจทั้งชุด

- [ ] **Step 1: รันและแนบผล** `cd backend && npm test` · `cd frontend && npm run check` · `cd frontend && npm run test:e2e`
- [ ] **Step 2: ตรวจตาม contract**
  - ทุกแถวของ "ลำดับการตรวจ" ใน api.md (send-code, verify-code, complete) มีเทสหรือเหตุผลที่ไม่ต้องมี
  - `005_email_signup.sql` ตรงกับ data-model.md ทุกบรรทัด และ 001–004 ไม่ถูกแก้ (`git diff --stat backend/migrations`)
  - `email_signups` ไม่อยู่ใน `RESTORE_TABLES` · `LEGACY_COLUMN_DEFAULTS.users` มีสองคอลัมน์ใหม่
  - Review Focus ทั้ง 5 ข้อมีเทสครอบ
- [ ] **Step 3: ตรวจความลับ**
  - `grep -rn "GMAIL_APP_PASSWORD\|\.password" backend/src/config backend/src/mail` → อ่านใน config และส่งให้ transport เท่านั้น
  - ไม่มี `console.*` ที่พิมพ์ `error.message` ของ mailer, รหัส หรือ token
  - `grep -rn "signup_token" frontend/src` → ไม่มี `localStorage`, `sessionStorage`, `searchParams` ใกล้ๆ
- [ ] **Step 4: ตรวจ dependency** `backend/package.json` เพิ่มแค่ `"nodemailer": "10.6.6"` · ไม่มี transport อื่นนอกจาก SMTP · frontend ไม่มี dependency ใหม่
- [ ] **Step 5: ตรวจหน้าเว็บ** token ทั้งสองธีม, ไม่มี hex ใหม่ใน JSX, 360px, lint warning ≤ 39
- [ ] **Step 6: ตรวจกฎความปลอดภัยของหุ่น** ไม่มีโค้ดใหม่แตะ `/cmd_vel`, launch หรือ shell
- [ ] **Step 7: รายงาน PASS/FAIL** FAIL → ส่งกลับ builder เจ้าของไฟล์

### Task 11 [lead]: migrate Supabase จริง (หลัง Task 10 PASS เท่านั้น)

ทุกคำสั่งรันใน `backend/` หลัง source nvm · ใช้ `node --env-file=.env` **ห้าม** `cat`, `echo`, `source` หรือพิมพ์ `DATABASE_URL`/`GMAIL_APP_PASSWORD` และห้ามเปิด `.env`

- [ ] **Step 1: ทดสอบใน schema ชั่วคราว**
  ```bash
  node --env-file=.env --input-type=module -e "process.env.MBOT2_TEST_DATABASE_URL = process.env.DATABASE_URL; await import('./test/postgres.test.js');"
  ```
  ต้องได้: `Supabase integration uses a disposable schema` เป็น `ok` (ไม่ใช่ skip), exit 0
- [ ] **Step 2: fingerprint ผู้ใช้เดิม** (คอลัมน์เดียวกับรอบก่อน + `google_sub` ไม่พิมพ์ค่า)
  ```bash
  node --env-file=.env --input-type=module -e "import {createHash} from 'node:crypto'; import {openPostgres} from './src/db/postgres.js'; const db = await openPostgres(process.env.DATABASE_URL); const r = (await db.query('SELECT id, email, password_hash, google_sub, status, role, is_owner, display_name FROM users ORDER BY id')).rows; console.log(r.length, createHash('sha256').update(JSON.stringify(r)).digest('hex')); await db.close();"
  ```
- [ ] **Step 3: backup + dry-run กู้คืน** (คำสั่งเดียวกับ Task 10 ของ plan รอบก่อน) → ต้องได้ `ok: true` ทั้งสองบรรทัด ไม่อย่างนั้น **หยุด** แล้วรายงานผู้ใช้
  ```bash
  node --env-file=.env --input-type=module -e "import {openPostgres} from './src/db/postgres.js'; import {readConfig} from './src/config/security.js'; import {createBackup, testRestore} from './src/system/backups.js'; const c = readConfig(process.env); const db = await openPostgres(c.databaseUrl); const b = await createBackup(db, c.backupDir, 'manual'); console.log(JSON.stringify({ id: b.id, ok: b.ok, file: b.file })); if (b.ok) console.log(JSON.stringify(await testRestore(db, c.backupDir, b.id))); await db.close();"
  ```
- [ ] **Step 4: รัน 005 บน `mbot2`**
  ```bash
  node --env-file=.env --input-type=module -e "import {readFileSync} from 'node:fs'; import {openPostgres, assertSchemaCurrent} from './src/db/postgres.js'; const db = await openPostgres(process.env.DATABASE_URL); await db.exec(readFileSync('migrations/postgres/005_email_signup.sql', 'utf8')); await assertSchemaCurrent(db); console.log('005 applied'); await db.close();"
  ```
- [ ] **Step 5: ตรวจผล**
  - รัน Step 2 ซ้ำ → จำนวนและ hash เท่าเดิม
  - `SELECT count(*) FROM users WHERE needs_display_name <> 0 OR email_verified_at IS NOT NULL` → 0
  - `SELECT count(*) FROM email_signups` → 0 · `relrowsecurity` ของ `email_signups` = true
- [ ] **Step 6: เปิด backend** (`npm start` ไม่เปิดซิม) ต้องไม่ล้มที่ `assertSchemaCurrent` · ให้ผู้ใช้ล็อกอินด้วยรหัสผ่านเดิม 1 ครั้ง และต้องไม่ถูกพาไป `/welcome`
- [ ] **ถ้ามีปัญหา** 005 อยู่ใน transaction ล้มกลางทาง = ไม่มีอะไรเปลี่ยน · ย้อนด้วยการกู้ backup จาก Step 3 ที่ `/admin/backups` · ห้าม `DROP COLUMN` เองถ้ามีผู้ใช้สมัครด้วยอีเมลแล้ว

### Task 12 [ผู้ใช้] (+ lead ในขั้น 6): Gmail App Password และทดสอบจริง

- [ ] 1. อ่าน `docs/EMAIL_SETUP.md` (จาก Task 2)
- [ ] 2. เปิด 2-Step Verification ของบัญชี Gmail ที่จะใช้ส่ง
- [ ] 3. สร้าง App Password ชื่อ `mBot2 Maze Ops` ที่ `https://myaccount.google.com/apppasswords`
- [ ] 4. ใส่ `GMAIL_USER`, `GMAIL_APP_PASSWORD` (และ `MAIL_FROM_NAME` ถ้าต้องการ) ใน `backend/.env` ด้วยตัวเอง (agent ห้ามเปิดไฟล์นี้)
- [ ] 5. รีสตาร์ต backend → log ต้องมี `ส่งอีเมล: เปิด`
- [ ] 6. (หลัง Task 11) ทดสอบจริงร่วมกับ lead
  - สมัครด้วยอีเมลใหม่ → ได้อีเมลภาษาไทยที่มีรหัส (หัวเรื่องไม่มีรหัส) → ตั้งรหัสผ่าน → หน้า `/welcome` เติมส่วนหน้า `@` → บันทึก → `/console`
  - ขอรหัสด้วยอีเมลที่มีบัญชีแล้ว → หน้าเว็บตอบเหมือนเดิม แต่อีเมลที่ได้เป็นแบบ "มีบัญชีแล้ว"
  - สมัครด้วย Google บัญชีใหม่ → ถูกพาไป `/welcome` พร้อมชื่อจาก Google
  - บัญชีที่สมัครด้วยอีเมลแล้วกด Google อีเมลเดียวกัน → ผูกได้ และรหัสผ่านเดิมยังล็อกอินได้
  - ดู log ของ backend → ไม่มีรหัส 6 หลัก, token หรือ app password

---

## Self-review (architect)

- **ครอบ spec:** เป้าหมาย 1 → Task 7 · 2 → Task 3, 7 · 3 → Task 1, 4, 8 · 4 → ไม่ต้องแก้ (มีอยู่แล้ว) · 5 → Task 2, 12 · 6 → Task 1, 4 · 7 → Task 3 · "สิ่งที่ห้ามเกิด" → Task 3 (enumeration, ความลับ, bombing), Task 4 (บัญชีเก่า), Task 1/11 (ผู้ใช้เดิมไม่เห็นหน้าตั้งชื่อ) · เกณฑ์ว่าเสร็จ 1–7 → Task 1–4, 1, 6–9, 9, 11, 12 · คำถามข้อ 1 → Task 5
- **ชื่อที่ใช้ข้าม task ตรงกัน:** `createUser({ emailVerifiedAt, needsDisplayName })`, `linkGoogleSub(…, { keepPassword })`, `validateDisplayName`, `emailLocalPart`, `fakeMailer`, `codeFrom`, `completeSignup`, `saveProfile`, `normalizeCode`
- **การตัดสินใจของ architect ใน contract** (ให้ผู้ใช้ตรวจ): ตาราง `email_signups`, แถวหลอกสำหรับอีเมลที่มีบัญชี, scrypt สำหรับรหัส, token 30 นาที, อีเมลตัวเล็กสำหรับบัญชีทางอีเมล, Google สร้าง/ผูกแล้วตั้ง `email_verified_at`, ไม่ audit send/verify, หน้าตั้งชื่อบังคับที่หน้าเว็บเท่านั้น, path `/welcome`, เพดาน 300 ฉบับ/วัน/เครื่อง, ไม่มีลิงก์ในอีเมล
