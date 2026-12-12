# หน้าล็อกอิน/สมัครใหม่ + เข้าสู่ระบบด้วย Google (design)

วันที่ 12 ธ.ค. 2569 · ต่อจากระบบบัญชีเดิม (session cookie `sid` ของแอป, ไม่ใช้ Supabase Auth)
ต้นแบบหน้าตา: [`docs/mockup/auth-a2.html`](../../mockup/auth-a2.html) (เปิดในเบราว์เซอร์ได้เลย)

## ทำไม

ผู้ใช้อยากให้เว็บสมัครและล็อกอินได้ **เหมือนเว็บทั่วไป** และกด "เข้าสู่ระบบด้วย Google" ได้
คนใหม่จะได้ไม่ต้องจำรหัสผ่านเพิ่ม และหน้าล็อกอิน/สมัครจะดูทันสมัยขึ้น

## เป้าหมาย

1. ออกแบบหน้า `/login`, `/register` และ `/admin/login` ใหม่ตามแบบ A2
2. เพิ่มการเข้าสู่ระบบและสมัครด้วย Google โดย backend คุยกับ Google เองแบบ OAuth 2.0 / OpenID Connect
3. สมัครแบบเปิด ใครก็สมัครได้ ไม่ต้องมีรหัสเชิญ
4. รหัสผ่านขั้นต่ำเปลี่ยนจาก 12 เป็น **8** ตัว
5. หน้าสมัครมีช่อง **ยืนยันรหัสผ่าน**

## ไม่ทำในรอบนี้

- **รหัสเชิญ** เก็บไว้ใช้ในอนาคต โดยมีไอเดียว่าอาจใช้คุมสิทธิ์รันซิมหรือหุ่นจริง
  - ห้ามลบโค้ด ตาราง `invites` และ endpoint `/admin/invites`
  - แค่เอาออกจากหน้าสมัครและจากตัวเลือกในหน้าตั้งค่า
- ลืมรหัสผ่านทางอีเมล (ลิงก์ยังพาไป `/contact` เหมือนเดิม), ยืนยันอีเมล, 2FA และ CAPTCHA
- "จำฉันไว้" เพราะ session อยู่ได้ 7 วันอยู่แล้ว
- ให้ผู้ใช้ที่สมัครผ่าน Google ตั้งรหัสผ่านเพิ่มทีหลัง หรือยกเลิกการผูก Google
- ผู้ให้บริการอื่น (Facebook, GitHub, LINE)

## สิ่งที่ห้ามเกิด (ถึงทำงานได้ก็ถือว่าล้มเหลว)

- **ยึดบัญชีคนอื่นได้:** ผูก Google เข้าบัญชีเดิมด้วยอีเมลที่ Google ยังไม่ยืนยัน (`email_verified` ไม่เป็น `true`)
- **รหัสลับหลุด:** `GOOGLE_CLIENT_SECRET` หรือ token ของ Google ไปโผล่ในเบราว์เซอร์, URL, log หรือ audit
- **พึ่งของภายนอก:** โหลดสคริปต์หรือฟอนต์ของ Google เพื่อทำปุ่ม เพราะกระทบคุกกี้ตาม PDPA
- **กระทบผู้ใช้เดิม:** ผู้ใช้เดิมล็อกอินด้วยรหัสผ่านไม่ได้ หรือบัญชีเดิมเสียหายหลัง migrate
- **open redirect:** พารามิเตอร์ `next` พาออกนอกเว็บได้
- **บัญชีที่ถูกระงับหรือแบน** เข้าได้ผ่าน Google

## ข้อจำกัด

- **backend ฟังเฉพาะ loopback** (`127.0.0.1:8000`) และเข้าผ่าน Vite proxy ที่ `127.0.0.1:5173`
  - redirect URI ตอน dev คือ `http://127.0.0.1:5173/api/v1/auth/google/callback`
  - cookie จึงเป็น same-origin กับหน้าเว็บ
- **ห้ามเพิ่ม dependency** ให้ใช้ `fetch` และ `node:crypto` ของ Node
- **ฐานข้อมูลมีสองแบบ** (SQLite สำหรับเทส/dev และ Supabase Postgres) ต้องแก้ทั้งคู่ และห้ามแก้ migration เดิม
- **ทุกเครื่องในทีม** ต้องใส่ `GOOGLE_CLIENT_ID` และ `GOOGLE_CLIENT_SECRET` ใน `backend/.env` ถ้าไม่ใส่ เว็บต้องยังใช้งานได้ แต่ซ่อนปุ่ม Google
- **ใน Google Console** ต้องกด Publish แอป (scope `openid email profile` ไม่ต้องรอ Google ตรวจ) ไม่อย่างนั้นเข้าได้เฉพาะบัญชีทดสอบ

## วิธีที่พิจารณา

| วิธี | ข้อดี | ข้อเสีย |
|---|---|---|
| **1. backend คุยกับ Google เอง (OAuth code flow + PKCE)** ✅ เลือก | ไม่เพิ่ม library, รหัสลับอยู่ที่ server, ใช้ session/สิทธิ์/การระงับเดิมได้ทั้งหมด, ไม่มีสคริปต์ภายนอกบนหน้า, ทำปุ่มตาม mockup ได้ | หน้าเว็บเด้งไปหน้า Google ก่อน 1 จังหวะ |
| 2. ปุ่มสำเร็จรูป Google Identity Services | มีป๊อปอัปและ One Tap | ต้องโหลดสคริปต์ Google ซึ่งกระทบคุกกี้ PDPA และ Google คุมหน้าตาปุ่มเอง |
| 3. Supabase Auth | ตั้งค่าใน dashboard | มีระบบบัญชี 2 ชุดต้องจับคู่กัน, เพิ่ม `supabase-js` และผูกกับ Supabase |

ผู้ใช้เลือกวิธีที่ 1

## กฎของบัญชี (ผู้ใช้ตกลงแล้ว)

| สถานการณ์ | ผลลัพธ์ |
|---|---|
| Google ที่เคยผูกไว้แล้ว (หาเจอด้วย `google_sub`) | เข้าบัญชีนั้น |
| อีเมล Google ตรงกับบัญชีเดิม และ `email_verified = true` | ผูก `google_sub` เข้าบัญชีเดิม **ลบรหัสผ่านเดิมและเตะทุก session ออก** แล้วเข้าสู่ระบบ (แก้หลัง QA 2026-12-12 เพื่อปิด pre-account hijacking เพราะการสมัครด้วยรหัสผ่านยังไม่ยืนยันอีเมล ผู้ใช้อนุมัติแล้ว) |
| อีเมล Google ยังไม่ยืนยัน | ปฏิเสธ (`GOOGLE_EMAIL_UNVERIFIED`) ไม่สร้างและไม่ผูกบัญชี |
| คนใหม่ และเว็บเปิดรับสมัคร | สร้างบัญชี `member` ใช้ชื่อจาก Google (ตัดที่ 40 ตัว ถ้าว่างใช้ส่วนหน้า @ ของอีเมล) ไม่มีรหัสผ่าน |
| คนใหม่ แต่เว็บปิดรับสมัคร | ปฏิเสธ (`REGISTRATION_CLOSED`) คนที่มีบัญชีแล้วยังเข้าได้ |
| บัญชีถูกระงับหรือแบน | ปฏิเสธ (`SUSPENDED`) เหมือนล็อกอินด้วยรหัสผ่าน |
| เข้าจาก `/admin/login` | ใช้ flow เดียวกัน สิทธิ์ขึ้นกับบทบาทในเว็บ ถ้าไม่ใช่ผู้ดูแลจะเห็นหน้า "บัญชีนี้ไม่มีสิทธิ์เข้าหลังบ้าน" แบบเดิม |
| *(การตัดสินใจของ Claude)* บัญชีที่ตรงกัน (ด้วย `google_sub` หรืออีเมล) มีสถานะ `deleted` | ปฏิเสธ (`ACCOUNT_DELETED` "บัญชีนี้ถูกลบแล้ว ติดต่อผู้ดูแล") ไม่ฟื้นบัญชีและไม่สร้างใหม่ เพราะอีเมลยัง unique อยู่ในแถวเดิม ต้องค้นหาโดยรวมแถว deleted ด้วย เพื่อไม่ให้ไปชน unique constraint จนได้ 500 |
| *(การตัดสินใจของ Claude)* อีเมลตรงกับบัญชีที่ผูก `google_sub` อื่นไว้แล้ว | ปฏิเสธ (`GOOGLE_ACCOUNT_MISMATCH` "อีเมลนี้ผูกกับบัญชี Google อื่นแล้ว") ห้ามเขียนทับ sub เดิม เพราะจะกลายเป็นช่องยึดบัญชี |
| บัญชีที่ไม่มีรหัสผ่าน (สมัครผ่าน Google) ลองล็อกอินด้วยรหัสผ่าน | ตอบ `BAD_CREDENTIALS` เหมือนรหัสผิด ต้องเทียบกับ dummy hash ด้วย เพื่อไม่ให้รู้ได้จากเวลาตอบ |
| บัญชีที่ไม่มีรหัสผ่านเรียก `/me/password` | ปฏิเสธ หน้าบัญชีซ่อนเมนูเปลี่ยนรหัสผ่าน |

**โหมดสมัคร**
- ค่าเริ่มต้นเปลี่ยนจาก `invite` เป็น `open`
- migration เปลี่ยนค่า `registration = 'invite'` ที่บันทึกไว้เป็น `open`
- หน้าตั้งค่าแสดงแค่ เปิด / ปิด
- *(การตัดสินใจของ Claude)* validator ของ settings API รับแค่ `open` และ `closed` จึงตั้งค่า `invite` ใหม่ไม่ได้อีก
  - โค้ด branch รหัสเชิญใน `/auth/register`, ตาราง `invites` และ `/admin/invites` ยังอยู่ แต่ไม่ถูกใช้
  - ถ้ายังมีค่า `invite` ค้างอยู่ (เช่น migration ยังไม่รัน) ให้ทั้ง Google และฟอร์มทำเหมือน `closed` สำหรับคนใหม่

## Flow ของ Google (ตัดสินใจแล้ว)

```
เบราว์เซอร์                     backend                                   Google
กดปุ่ม (ลิงก์ธรรมดา) ──► GET /api/v1/auth/google/start?next=/console
                         สร้าง state, nonce, PKCE verifier (สุ่มด้วย node:crypto)
                         เก็บใน cookie g_oauth (HttpOnly, SameSite=Lax,
                         Path=/api/v1/auth/google, อายุ 10 นาที)
                 ◄── 302 ไปหน้าเลือกบัญชี ──────────────────────────────────►
                         scope=openid email profile, prompt=select_account
                 ◄───────────────────────────── 302 กลับมาพร้อม code + state
GET /api/v1/auth/google/callback ──► ตรวจ state ตรงกับ cookie
                         แลก code ที่ token endpoint (ใช้ client secret + verifier)
                         อ่าน id_token แล้วตรวจ iss, aud = client id, exp, nonce, email_verified
                         หา/ผูก/สร้างบัญชีตามตารางกฎ → สร้าง session (sid) → ลบ g_oauth
                 ◄── 302 ไปที่ next (สำเร็จ) หรือ /login?error=<CODE> (ไม่สำเร็จ)
```

**การตรวจ id_token**
- ได้มาจาก token endpoint ของ Google โดยตรงผ่าน TLS ตาม OIDC Core ข้อ 3.1.3.7 จึงไม่ต้องตรวจลายเซ็น
- แต่ต้องตรวจ claim ครบ: `iss`, `aud`, `exp`, `nonce` และ `email_verified`

**กติกาอื่นของ flow**
- **`next`** *(การตัดสินใจของ Claude)*: backend ใช้ allowlist เดียวกับ `loginDestination` ใน `frontend/src/pages/Auth.jsx`
  - รับเฉพาะ path ภายใต้ `/console`, `/admin` และ `/account` แต่ไม่รับ `/admin/login`
  - ไม่รับ backslash และไม่รับ `//`
  - ถ้าไม่ผ่าน: เริ่มจาก `/login` ไปที่ `/console` / เริ่มจาก `/admin/login` ไปที่ `/admin`
  - ควรแยกฟังก์ชันนี้เป็นของกลางที่ทั้งสองฝั่งเทสด้วยชุดกรณีเดียวกัน
- **กรณีผิดพลาด**: กลับไปที่ `/login?error=<CODE>` ไม่ใส่รายละเอียดอื่นใน URL
  - ถ้าเริ่มจาก `/admin/login` ให้กลับไปที่ `/admin/login?error=<CODE>`
  - รหัสที่ใช้: `GOOGLE_CANCELLED`, `GOOGLE_FAILED`, `GOOGLE_EMAIL_UNVERIFIED`, `GOOGLE_ACCOUNT_MISMATCH`, `ACCOUNT_DELETED`, `REGISTRATION_CLOSED`, `SUSPENDED`, `GOOGLE_NOT_CONFIGURED`
- **rate limit**: จำกัดต่อ IP ที่ `start` และ `callback` ในระดับเดียวกับ login
- **audit**: เขียนเมื่อสมัครผ่าน Google (`user.register`) และเมื่อผูก Google เข้าบัญชีเดิม (`auth.google_link`) ห้ามใส่ token หรือ code ลงไป
- **maintenance mode**: path `/auth/*` เปิดอยู่แล้วใน maintenance gate จึงทำงานเหมือนล็อกอินด้วยรหัสผ่าน
- **เทส**: การคุยกับ Google ต้องฉีดเข้า `createApp` (เช่น `googleClient`) เพื่อให้ใช้ Google ปลอมได้ เทสห้ามต่อเน็ตจริง

**ค่าตั้ง** (เพิ่มใน `.env.example` และ `readConfig`)
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` (ค่าเริ่มต้น `http://127.0.0.1:5173/api/v1/auth/google/callback`)

ถ้าไม่มี client id หรือ secret
- ให้ถือว่าปิด Google
- `start` ตอบด้วย redirect `GOOGLE_NOT_CONFIGURED`
- หน้าเว็บต้องรู้ว่าปิดอยู่ เพื่อซ่อนปุ่ม เช่น เพิ่ม `google_login: boolean` ใน `GET /site` (ให้ architect กำหนดชื่อใน contract)

## ข้อมูลที่เปลี่ยน

- **`users.password_hash`** เปลี่ยนเป็น nullable
- **`users.google_sub`** เพิ่มคอลัมน์ `TEXT` ที่เป็น unique และ nullable
- **Postgres**: เพิ่ม `backend/migrations/postgres/004_google_login.sql` ซึ่งต้องทำ 3 อย่าง
  - ปลด NOT NULL ของ `password_hash`
  - เพิ่ม `google_sub`
  - เปลี่ยนค่า registration จาก invite เป็น open
- **SQLite**: แก้ใน `src/db/schema.sql` และ additions ใน `src/db/index.js`
  - การปลด NOT NULL ใน SQLite ต้อง rebuild ตาราง ให้ builder เลือกวิธีที่ปลอดภัยกับ foreign key
- *(การตัดสินใจของ Claude)* **ตรวจ schema ตอนเปิด backend**: เมื่อใช้ Postgres แล้วไม่พบคอลัมน์ `users.google_sub` ให้หยุดทันที พร้อมข้อความภาษาไทยว่า "ต้องรัน migration 004 ก่อน" แทนที่จะไปพังตอนล็อกอิน
- **`publicUser`**: เพิ่ม `has_password: boolean` และห้ามส่ง `google_sub` ออกไป
- **`MIN_PASSWORD_LENGTH`**: เปลี่ยนเป็น 8 (มีผลกับสมัคร, เปลี่ยนรหัสผ่าน และ `create-owner`) และแก้เทสที่เช็ก 12

## การ migrate Supabase จริง (ผู้ใช้ตัดสินแล้ว)

ผู้ใช้อนุญาตเมื่อ 12 ธ.ค. 2569 ให้ Claude เป็นคนทำเอง
1. ทดสอบ migration ด้วย `test/postgres.test.js` ใน schema ชั่วคราว `mbot2_test_*` ซึ่งสร้างและลบเองในรอบเทส โดยใช้ connection เดียวกับ `DATABASE_URL` และไม่พิมพ์ค่าออกมา
2. รัน `004_google_login.sql` บน schema `mbot2` จริง **หลัง qa-reviewer ให้ PASS แล้วเท่านั้น**
3. ก่อนรัน ให้ backup ผ่านระบบสำรองข้อมูลของแอป
4. หลังรัน ให้ตรวจว่าผู้ใช้เดิมยังล็อกอินด้วยรหัสผ่านได้

## หน้าเว็บ (ตาม `docs/mockup/auth-a2.html`)

**โครงหน้า**
- **ซ้าย:** ชื่อเว็บ, หัวข้อใหญ่ (ล็อกอิน: "ห้องควบคุม ฝูงหุ่นสำรวจ" / สมัคร: "เริ่มสำรวจ เขาวงกตแรก"), คำอธิบาย 1 บรรทัด และเส้นทางเขาวงกตที่วาดตัวเองเป็นลายพื้นหลัง
  - **ไม่มี** สถานะระบบและรูปหุ่น
- **ขวา:** ฟอร์ม และมีลิงก์ "← กลับหน้าแรก" มุมขวาบน
- **มือถือ:** ฝั่งซ้ายย่อเป็นแถบด้านบนสูงประมาณ 100px

**ล็อกอิน**
- ปุ่ม Google → "หรือใช้อีเมล" → อีเมล → รหัสผ่าน (มีปุ่มแสดง) → ลืมรหัสผ่าน? → ปุ่มเข้าสู่ระบบ → ลิงก์ไปหน้าสมัคร
- **error**: กล่องแจ้งด้านบนฟอร์ม ข้อความภาษาไทยมาจาก `?error=` หรือจาก API ส่วน error ของแต่ละช่องอยู่ใต้ช่องนั้น

**สมัคร**
- ปุ่ม Google → ชื่อที่แสดง → อีเมล → รหัสผ่าน (แถบความแข็งแรง 4 ขั้น + "อย่างน้อย 8 ตัวอักษร") → ยืนยันรหัสผ่าน → ปุ่มสร้างบัญชี → "การสมัครถือว่ายอมรับข้อตกลงการใช้งานและนโยบายความเป็นส่วนตัว" (ลิงก์ไป `/terms`, `/privacy`) → ลิงก์ไปหน้าล็อกอิน
- **ตรวจในหน้าเว็บก่อนส่ง:** รหัสผ่านทั้งสองช่องต้องตรงกัน ไม่ตรงให้ขึ้น "รหัสผ่านทั้งสองช่องไม่ตรงกัน" และไม่ส่งฟอร์ม
- **API:** ยังรับ `password` ค่าเดียวเหมือนเดิม
- **แถบความแข็งแรง:** ใช้แนะนำเท่านั้น ไม่บล็อกการส่งถ้ายาวถึง 8 ตัว

**ปุ่ม Google**
- เป็นลิงก์ `<a href="/api/v1/auth/google/start?next=...">` ไม่ใช้ `fetch`
- สไตล์ตามแนวทางของ Google และโลโก้ G สี่สีเป็น SVG ในโค้ด
  - **ธีมมืด**: พื้น `#131314`, ขอบ `#8E918F`, ตัวอักษร `#E3E3E3`
  - **ธีมสว่าง** *(การตัดสินใจของ Claude)*: ใช้แบบสว่างของ Google คือพื้น `#FFFFFF`, ขอบ `#747775`, ตัวอักษร `#1F1F1F`
  - เก็บเป็นคู่ token ตามธีม (เช่น `--google-bg`, `--google-line`, `--google-ink`)
- ซ่อนเมื่อ backend ไม่ได้ตั้งค่า Google
- กดแล้วแสดงสถานะกำลังโหลด

**กติกาดีไซน์**
- ใช้ token ใน `styles/tokens.css` ทั้งหมด และต้องทำ **ธีมสว่าง** ด้วย (mockup แสดงแค่ธีมมืด)
- ถ้าต้องมีค่าใหม่ เช่น เงาเรืองแสงของปุ่ม ให้เพิ่มเป็น token
- อนิเมชันของเส้นทางเขาวงกตต้องหยุดเมื่อผู้ใช้ตั้ง `prefers-reduced-motion`
- ใช้ได้ที่ 360px, 768px และ desktop

**หน้าที่แก้ร่วมด้วย**
- `pages/admin/Settings.jsx`: ตัวเลือกโหมดสมัครเหลือแค่ เปิด / ปิด
- หน้าบัญชี (`Account`): ซ่อนส่วนเปลี่ยนรหัสผ่านเมื่อ `has_password = false`
- ข้อความ "อย่างน้อย 12 ตัวอักษร" ทุกจุดเปลี่ยนเป็น 8

## เอกสารที่ต้องเพิ่ม

- **`docs/GOOGLE_SETUP.md`**: วิธีสร้าง OAuth Client ใน Google Cloud Console
  - ประเภทเว็บแอป, redirect URI สำหรับ dev, scope และการกด Publish
  - ให้ใส่ค่าใน `.env` ของแต่ละเครื่อง
  - ห้ามส่ง secret ทางแชทสาธารณะ
- **`docs/api.md`** และ **`docs/data-model.md`**: อัปเดตตาม contract (หน้าที่ของ architect)

## เกณฑ์ว่าเสร็จ

1. `npm test` ของ backend ผ่าน และมีเทสครอบทุกแถวในตารางกฎของบัญชี (ใช้ Google ปลอม)
   - state ไม่ตรง → ปฏิเสธ
   - nonce, aud หรือ iss ผิด → ปฏิเสธ
   - `next` ภายนอก → กลับไปที่ `/console`
   - secret, token และ code ไม่โผล่ใน audit หรือ response
2. `npm run check` ของ frontend ผ่าน ได้ lint 0 error และจำนวน warning ไม่มากกว่า 39
3. มีเทส Vitest ของการตรวจรหัสผ่านไม่ตรงกัน และของการซ่อนหรือแสดงปุ่ม Google
4. มี E2E ของ Playwright ที่รันทั้ง desktop และ 360px
   - หน้าล็อกอินและสมัครแสดงครบ
   - รหัสยืนยันไม่ตรงแล้วส่งไม่ได้
   - `?error=SUSPENDED` แสดงข้อความถูก
   - ไม่มี scroll แนวนอน
5. ผู้ใช้เดิมที่มีรหัสผ่านยังล็อกอินได้หลัง migrate ทั้งใน SQLite และ Postgres
6. ทดสอบกับ Google จริงด้วยมือ 1 รอบหลังผู้ใช้ตั้งค่า OAuth Client เสร็จ (qa-reviewer ทำเองไม่ได้)

## สิ่งที่ปล่อยให้ builder ตัดสิน

- ชื่อไฟล์และโครงภายใน domain `auth/` เช่น แยกเป็น `auth/google.js` ตามแบบ route → service → repo
- วิธี rebuild ตาราง `users` ใน SQLite
- สูตรของแถบความแข็งแรงรหัสผ่าน
- จะทำ component ร่วม (เช่น `AuthLayout`) ไว้ใน `layouts/` หรือ `features/auth/`
