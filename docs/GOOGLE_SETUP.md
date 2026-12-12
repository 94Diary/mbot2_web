# ตั้งค่าเข้าสู่ระบบด้วย Google

คู่มือนี้พาสร้าง OAuth Client ใน Google Cloud Console แล้วเอาค่ามาใส่ใน backend
ไม่ตั้งค่าก็ได้ เว็บยังใช้งานได้ตามปกติ แค่จะไม่มีปุ่ม "เข้าสู่ระบบด้วย Google"

รายละเอียดการทำงานอยู่ใน `docs/api.md` ส่วน "บัญชีและ Google (2026-12-12)"

## 1. สร้างโปรเจกต์และหน้าขอความยินยอม (OAuth consent screen)

1. เปิด [Google Cloud Console](https://console.cloud.google.com/) แล้วสร้างโปรเจกต์ใหม่ (หรือเลือกโปรเจกต์ของทีม)
2. ไปที่ **APIs & Services → OAuth consent screen**
   - User type: **External**
   - กรอกชื่อแอป (เช่น `mBot2 Maze Ops`) และอีเมลติดต่อ
   - Scopes: เลือกแค่ `openid`, `email` และ `profile` ไม่ต้องเพิ่มอย่างอื่น
3. กด **Publish app** ให้สถานะเป็น "In production"
   - scope ชุดนี้ไม่ต้องรอ Google ตรวจ
   - ถ้าไม่กด Publish จะเข้าได้เฉพาะบัญชีที่อยู่ในรายชื่อ Test users เท่านั้น

## 2. สร้าง OAuth Client ID

1. ไปที่ **APIs & Services → Credentials → Create credentials → OAuth client ID**
2. Application type: **Web application**
3. **Authorized redirect URIs** ใส่ค่านี้ให้ตรงทุกตัวอักษร (ไม่มี `/` ต่อท้าย)

   ```
   http://127.0.0.1:5173/api/v1/auth/google/callback
   ```

   - Google ยอมให้ใช้ `http` เฉพาะ localhost หรือ IP loopback เท่านั้น
   - ต้องเปิดเว็บที่ `http://127.0.0.1:5173` **ไม่ใช่** `http://localhost:5173` เพราะ cookie แยกตามชื่อ host
     ถ้าเริ่มจาก `localhost` แล้ว Google ส่งกลับมาที่ `127.0.0.1` cookie ของขั้นตอนนี้จะหาย และได้ `GOOGLE_FAILED`
4. **Authorized JavaScript origins** ไม่ต้องใส่ (เว็บไม่ได้โหลดสคริปต์ของ Google)
5. กด Create แล้วจด **Client ID** และ **Client secret** ไว้

## 3. ใส่ค่าใน backend ของแต่ละเครื่อง

แต่ละคนในทีมใส่ใน `backend/.env` ของเครื่องตัวเอง (ไฟล์นี้ไม่ถูก commit)

```
GOOGLE_CLIENT_ID=<Client ID จากขั้นที่ 2>
GOOGLE_CLIENT_SECRET=<Client secret จากขั้นที่ 2>
# ไม่ต้องตั้งถ้าใช้ค่าเริ่มต้น http://127.0.0.1:5173/api/v1/auth/google/callback
# GOOGLE_REDIRECT_URI=
```

จากนั้นรีสตาร์ต backend (`cd backend && npm start`) แล้วดู log ตอนเปิด

```
Google sign-in: เปิด
```

ถ้าขึ้น `Google sign-in: ปิด` แปลว่ายังขาด `GOOGLE_CLIENT_ID` หรือ `GOOGLE_CLIENT_SECRET`

## 4. ถ้าไม่ใส่ค่า

- เว็บทำงานได้ปกติ สมัครและล็อกอินด้วยอีเมลและรหัสผ่านได้เหมือนเดิม
- `GET /api/v1/site` ตอบ `google_login: false` หน้าเว็บจึงซ่อนปุ่ม Google
- ถ้ามีคนเปิด `/api/v1/auth/google/start` ตรงๆ จะถูกพากลับไปที่ `/login?error=GOOGLE_NOT_CONFIGURED`

## 5. เก็บ client secret ให้ปลอดภัย

- **ห้ามส่ง client secret ทางแชทสาธารณะ** ห้ามแปะใน issue หรือ PR และ **ห้าม commit** ลง git
- ส่งให้เพื่อนในทีมผ่านช่องทางส่วนตัวที่ไว้ใจได้เท่านั้น
- ถ้าหลุด: ใน Console ไปที่ Credentials → เลือก OAuth client → กด **Reset secret** แล้วแจกค่าใหม่ให้ทุกเครื่อง
- backend ไม่พิมพ์ client secret, code หรือ token ลง log หรือ audit

## 6. แก้ปัญหา

| อาการ | สาเหตุที่พบบ่อย | วิธีแก้ |
|---|---|---|
| Google ขึ้น `Error 400: redirect_uri_mismatch` | redirect URI ใน Console ไม่ตรงกับ `GOOGLE_REDIRECT_URI` (เช่น ใช้ `localhost`, มี `/` ต่อท้าย หรือพอร์ตผิด) | แก้ใน Console ให้เป็น `http://127.0.0.1:5173/api/v1/auth/google/callback` ตรงตัวอักษร รอสักครู่แล้วลองใหม่ |
| Google ขึ้น `Error 403: access_blocked` | แอปยังไม่ได้ Publish และบัญชีที่ใช้ไม่อยู่ใน Test users | กด **Publish app** ในหน้า OAuth consent screen |
| กลับมาที่ `/login?error=GOOGLE_NOT_CONFIGURED` | backend ไม่มี `GOOGLE_CLIENT_ID` หรือ `GOOGLE_CLIENT_SECRET` | ใส่ค่าใน `backend/.env` แล้วรีสตาร์ต ดู log `Google sign-in: เปิด` |
| กลับมาที่ `/login?error=GOOGLE_FAILED` (โดยเฉพาะหลังเปลี่ยนเครื่อง) | เปิดเว็บผ่าน `localhost` แทน `127.0.0.1`, ค้างหน้าเลือกบัญชีเกิน 10 นาทีจน cookie หมดอายุ, client secret ผิด หรือเวลาเครื่องคลาดเคลื่อน | เปิดเว็บที่ `http://127.0.0.1:5173` แล้วกดปุ่มใหม่ ตรวจ client secret และนาฬิกาของเครื่อง |
| `?error=GOOGLE_EMAIL_UNVERIFIED` | อีเมลของบัญชี Google ยังไม่ได้ยืนยัน | ยืนยันอีเมลกับ Google ก่อน |
| `?error=GOOGLE_ACCOUNT_MISMATCH` | อีเมลนี้ผูกกับบัญชี Google อื่นไว้แล้ว | ใช้บัญชี Google เดิมที่เคยผูก หรือติดต่อผู้ดูแล |
| `?error=REGISTRATION_CLOSED` | เว็บปิดรับสมัคร และบัญชี Google นี้ยังไม่มีบัญชีในเว็บ | ให้ผู้ดูแลเปิดรับสมัครในหน้าตั้งค่า |
