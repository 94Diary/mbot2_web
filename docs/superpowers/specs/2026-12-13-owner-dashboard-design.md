# Dashboard เจ้าของระบบ (design)

วันที่ 13 ธ.ค. 2569 · branch `feature/admin-dashboard` · สถานะ: รอผู้ใช้อนุมัติ
contract กลาง: `docs/api.md` ส่วน "Dashboard เจ้าของระบบ (2026-12-13)" · `docs/data-model.md` ส่วน "daily_visits: migration 006"
ทำคู่กับ: `docs/superpowers/specs/2026-12-13-guest-trial-tour-design.md` (ระบบ guest ที่ทำให้นับ guest ได้) · ลำดับงานอยู่ในข้อ 13

## 1. เป้าหมาย

หน้า `/admin` (Dashboard) สำหรับ **เจ้าของระบบ** ดูสุขภาพระบบและความปลอดภัยก่อน ไม่ใช่สถิติบทเรียน
รอบนี้ทำข้อมูลและ contract ให้ครบ ส่วน UI ทำให้ใช้งานได้พอ (เฟสถัดไปผู้ใช้จะรีดีไซน์หน้าตาทั้งหน้า)

เนื้อหาเรียงจากบนลงล่าง:
1. **แถบสุขภาพระบบ** 6 จุด: เซิร์ฟเวอร์ · ฐานข้อมูล · สำรองข้อมูล · ดิสก์ · ROS · ซิม เป็นสีเขียว/เหลือง/แดง กดแล้วไป `/admin/system` · ใช้ฟังก์ชันเดียวกับ `/admin/system` (ข้อ 4.1)
2. **ต้องจัดการ**: สำรองข้อมูลเกิน 26 ชม. · ดิสก์ใกล้เต็ม · ซิมล้มล่าสุด · ล็อกอินล้มเหลวเกินเกณฑ์ · บัญชีถูกระงับ · ข้อความใหม่ · มีเจ้าของคนเดียว (+ โหมดปิดปรับปรุงที่มีอยู่เดิม)
3. **KPI 4 ช่อง** เทียบช่วงก่อนหน้า: คนเข้า (สมาชิก + guest) · สมาชิกใหม่ · ภารกิจ + % สำเร็จ · guest ที่สมัครระหว่างใช้
4. **กราฟคนเข้าต่อวัน** แท่งซ้อน สมาชิก/guest จากตารางใหม่ `daily_visits`
5. **ลำดับการใช้ซิม** (ฟิลด์ `funnel` เดิม)
6. **ความปลอดภัย**: ล็อกอินล้มเหลว + การเปลี่ยนบทบาทล่าสุด
7. **กิจกรรมล่าสุด** เฉพาะ action สำคัญ แสดงเป็นข้อความไทย
8. **ส่งออก CSV** ข้อมูลรายวัน + KPI ของช่วงที่เลือก

แก้บั๊ก 3 ข้อ:
- (ก) `Dashboard.jsx` เรียก `sim[0]` ตรงๆ หน้าพังเมื่อ `data.sim` เป็น null → response ใหม่ไม่มี `sim` แล้ว สถานะซิมอยู่ใน `health` ที่มีครบ 6 รายการเสมอ
- (ข) todo `suspended` นับรวม `banned` แต่ลิงก์ไป `status=suspended` → นับเฉพาะ `status = 'suspended'` (บัญชีแบนถาวรไม่ใช่งานที่ต้องจัดการ)
- (ค) `RESULT[r.result].label` พังเมื่อ result ไม่รู้จัก → เพิ่ม `resultInfo(key)` ใน `lib/format.js` ที่มีค่า fallback และใช้แทน `RESULT[...]` ทุกที่

ประสิทธิภาพ: เดิมยิงคิวรีราว 20 ตัวต่อกันทีละตัว → รวมเหลือ 9 คิวรีแบบ aggregate ต่อตาราง แล้วรันพร้อมกันด้วย `Promise.all` (ข้อ 3.3)

## 2. ไม่ทำในรอบนี้

- ย้าย "บทเรียนยอดนิยม", `lesson_completion`, "สนามที่ใช้บ่อย" ไปหน้าบทเรียน/ภารกิจ: **รอบนี้แค่ตัดออกจาก dashboard** ยังไม่สร้างของใหม่ในหน้าปลายทาง (ข้อมูลยังอยู่ในฐานข้อมูล ทำได้ในรอบรีดีไซน์)
- ฟิลด์ที่ตัดทิ้งจาก response: `lessons`, `worlds`, `lesson_completion`, `members_total`, `online`, `results`, `sim`, `kpi.users`, `kpi.active_7d`, `kpi.missions_range`, `kpi.missions_week`, `kpi.lesson_readers`, `per_day[].missions`, `per_day[].ok`, `failed_logins` (ย้ายไป `security`)
- รีดีไซน์หน้าตาเต็ม (เฟสถัดไป) · กราฟ library ใหม่ (ใช้ CSS bar แบบเดิม)
- นับผู้ที่ไม่ได้ล็อกอินและไม่ได้กด "ลองใช้แบบ guest" (ต้องใช้คุกกี้ติดตามหรือ IP → ไม่ทำ)
- แจ้งเตือนทางอีเมล/LINE เมื่อมีเรื่องต้องจัดการ
- ตั้งเกณฑ์แจ้งเตือนจากหน้าตั้งค่า (เกณฑ์อยู่ในโค้ด ข้อ 4.3)
- `POST /admin/missions/export` (มีใน api.md แต่ยังไม่ทำ ไม่เกี่ยวกับรอบนี้)

## 3. Approaches

### 3.1 เก็บจำนวนคนเข้ารายวัน
- **A. ตัวนับรวมต่อวัน `daily_visits(day, members, trials, trial_signups)` (เลือก)**
  - สมาชิก: นับตอนที่ request แรกของวัน (เวลาไทย) ผ่าน `userForToken` โดยใช้ `UPDATE users SET last_seen_at … WHERE last_seen_at < <เที่ยงคืนวันนี้>` ถ้าเปลี่ยน 1 แถว = คนนี้เพิ่งมาครั้งแรกของวัน → +1 · กันนับซ้ำด้วย row lock ของฐานข้อมูลเอง ไม่ต้องมีตารางรายคน
  - guest: +1 ตอนสร้าง session guest สำเร็จ (spec guest)
  - ข้อดี: ไม่มีข้อมูลรายบุคคล ไม่มี IP · ตารางโต 1 แถว/วัน · upsert คำสั่งเดียวใช้ได้ทั้ง SQLite และ Postgres
  - ข้อเสีย: KPI ช่วง 7/30 วันเป็น "ผลรวมคนเข้ารายวัน" ไม่ใช่จำนวนคนไม่ซ้ำทั้งช่วง (คนเดียวเข้า 3 วัน = 3)
- B. แถวต่อคนต่อวัน `(day, visitor_hash)` แล้ว `COUNT(DISTINCT)`: นับคนไม่ซ้ำทั้งช่วงได้ แต่เก็บพฤติกรรมรายคนรายวัน (PDPA) และโตตามจำนวนคน × วัน → ไม่เลือก
- C. อนุมานจาก `sessions.last_seen_at`: ค่าถูกเขียนทับ ย้อนหลังไม่ได้ และ guest ไม่มีแถว → ใช้ไม่ได้

### 3.2 สุขภาพระบบไม่เขียนตรรกะซ้ำ
- **A. ย้ายการอ่านค่าและการตัดสินสีไป `backend/src/system/health.js` (เลือก)** `/admin/system` และ `/admin/dashboard` เรียกฟังก์ชันเดียวกัน · หน้า `SystemStatus` เลิกคำนวณเกณฑ์เอง แสดงตาม `health` · todo "สำรองข้อมูล/ดิสก์" ก็อ่านจาก `health` ตัวเดียวกัน
- B. ฟังก์ชันกลางฝั่ง frontend แล้วให้ dashboard ยิง `/admin/system` อีกครั้ง: todo ที่คำนวณฝั่ง backend ต้องมีเกณฑ์ชุดที่สอง → ซ้ำ → ไม่เลือก

### 3.3 ประสิทธิภาพ
- **A. คิวรี aggregate ต่อตาราง (`SUM(CASE …)`) + `Promise.all` (เลือก)** เหลือ 9 คิวรี (ข้อ 4.4) · Postgres pool มี 5 connection จึงรันขนานได้จริง · SQLite (`node:sqlite` เป็น sync) ไม่ช้าลง · เพิ่ม index `audit_log(action, at)` ให้คิวรี funnel/ล็อกอินล้มเหลวไม่ต้องสแกนทั้งตาราง
- B. cache ผลไว้ 60 วินาที: ข้อมูลค้าง (กดสำรองข้อมูลแล้ว todo ไม่หาย) และต้องล้าง cache หลายจุด → ไม่ทำ
- C. ตารางสรุปที่อัปเดตตอนเขียน: ซับซ้อนเกินขนาดข้อมูลตอนนี้ → ไม่ทำ

### 3.4 สิทธิ์ส่งออก CSV
- **A. `dash.view` (เลือก)** ไฟล์มีแต่ตัวเลขรวมที่เห็นบนหน้าอยู่แล้ว ไม่มีข้อมูลรายบุคคล · ตรงกับแบบเดิมที่ `/admin/audit/export.csv` ใช้สิทธิ์ดู (`audit.view`)
- B. `data.delete` ("ลบหรือส่งออกข้อมูล"): ตั้งใจไว้สำหรับข้อมูลรายบุคคล (ภารกิจ/log ของทุกคน) · ถ้าใช้กับตัวเลขรวม คนที่ดู dashboard ได้แต่ไม่มี `data.delete` จะต้องจดตัวเลขเองจากหน้าจอ → ไม่เลือก
- ตอนนี้ admin และ owner มีทั้งสองสิทธิ์ ผลจริงจึงเท่ากัน ต่างกันเฉพาะถ้าในอนาคตแยกบทบาท

## 4. การทำงาน

### 4.1 `system/health.js`
- `systemSnapshot({ db, store, runner, backupDir })` คืนค่า `{ server, database, disk, ros, sim, backup }` ชุดเดียวกับที่ `/admin/system` ตอบอยู่ตอนนี้ (ย้ายโค้ดมาจาก `system/routes.js`) · การเช็กฐานข้อมูลที่ throw → `database.ok = false` ไม่ทำให้ทั้ง request ล้ม
- `healthItems(snapshot, now = Date.now())` คืน array 6 รายการ เรียงตามนี้เสมอ

| key | label | ok (เขียว) | warn (เหลือง) | bad (แดง) |
|---|---|---|---|---|
| `server` | เซิร์ฟเวอร์ | เสมอ (ถ้าตอบได้แปลว่าทำงาน) | – | – |
| `database` | ฐานข้อมูล | `database.ok` | – | `!database.ok` |
| `backup` | สำรองข้อมูล | ล่าสุด `ok` และอายุ < 26 ชม. | อายุ ≥ 26 ชม. · ยังไม่เคยสำรอง | รอบล่าสุด (ไม่นับ `pre-restore`) ล้มเหลว |
| `disk` | ดิสก์ | ว่าง > 15% | ว่าง ≤ 15% · อ่านค่าไม่ได้ | ว่าง ≤ 5% |
| `ros` | ROS | `ros_node_running` | – | ไม่เชื่อม |
| `sim` | ซิม | `sim.error === null` | `sim.error` มีค่า (ล้มล่าสุด) | – |

- ค่าคงที่ (export): `BACKUP_MAX_AGE_HOURS = 26`, `DISK_WARN_FREE_RATIO = 0.15`, `DISK_BAD_FREE_RATIO = 0.05`
- ข้อความ `text` (ภาษาไทย สร้างที่ backend):

| key / สถานะ | text |
|---|---|
| server | `ทำงาน 3 วัน · Node v22.12.0` (นาที/ชม./วัน แบบหน้าเดิม) |
| database ok / bad | `SQLite · 12 MB` หรือ `Postgres · 12 MB` / `ตรวจฐานข้อมูลไม่ผ่าน` |
| backup ok / warn อายุ / warn ไม่มี / bad | `ล่าสุด 5 ชม. ที่แล้ว · สำเร็จ` / `ล่าสุด 30 ชม. ที่แล้ว (เกิน 26 ชม.)` / `ยังไม่เคยสำรองข้อมูล` / `รอบล่าสุดล้มเหลว` |
| disk ok / warn / bad / อ่านไม่ได้ | `ว่าง 40 GB จาก 250 GB (16%)` / `ว่างเหลือ 9% (22 GB)` / `ว่างเหลือ 3% (7 GB)` / `อ่านพื้นที่ดิสก์ไม่ได้` |
| ros ok / bad | `เชื่อมแล้ว · ได้ข้อมูลทีมสด` หรือ `เชื่อมแล้ว · ยังไม่มีข้อมูลทีม` / `ยังไม่เชื่อม: <ros_error ตัดที่ 120 ตัว>` หรือ `ยังไม่เชื่อม` |
| sim ok / warn | `ไม่มีซิมรันอยู่` · `ซิมกำลังวิ่ง · Map1_Walled` (คำของ state ตามตาราง SIM เดิม) / `ล้มล่าสุด: BUILD_FAILED` |

### 4.2 ช่วงเวลา (วันตามเวลาไทย UTC+7)
- `day` = วันที่ตามปฏิทินไทย `YYYY-MM-DD` · เวลาเริ่มวัน = `new Date(day + 'T00:00:00+07:00').toISOString()`
- `range=7d`: ช่วงนี้ = วันนี้ + 6 วันก่อนหน้า (รวม 7 วัน วันนี้ยังไม่จบ) · ช่วงก่อน = 7 วันก่อนหน้านั้น
- `range=30d`: แบบเดียวกัน 30 วัน
- `range=all`: ช่วงนี้ = ทั้งหมด · ช่วงก่อน = null · กราฟแสดง 30 วันล่าสุด
- คิวรีตาราง timestamp ใช้ `>= เวลาเริ่มวันแรก` และ `< เวลาเริ่มวันถัดจากวันสุดท้าย` (สำหรับช่วงก่อน)
- ฟังก์ชันอยู่ที่ `db/visits.js` (ข้อ 9) และ dashboard.js ใช้ตัวเดียวกัน (ลบ `dayKey` เดิม)

### 4.3 ต้องจัดการ (todo) เรียงตามลำดับนี้ แสดงเฉพาะที่เข้าเงื่อนไข

| kind | เงื่อนไข | severity | text | link |
|---|---|---|---|---|
| `backup` | health `backup` ≠ ok | ตาม health | `สำรองข้อมูลล่าสุดเกิน 26 ชม.` / `ยังไม่เคยสำรองข้อมูล` / `สำรองข้อมูลรอบล่าสุดล้มเหลว` | `/admin/backups` |
| `disk` | health `disk` ≠ ok | ตาม health | `ดิสก์ใกล้เต็ม: <text ของ health>` | `/admin/system` |
| `sim_failed` | health `sim` = warn | warn | `ซิมล้มล่าสุด: <error.code>` | `/admin/system` |
| `failed_logins` | `auth.failed` ใน **24 ชม. ล่าสุด** ≥ **20** (ไม่ขึ้นกับ range) | bad | `ล็อกอินล้มเหลว <n> ครั้งใน 24 ชม. (เกณฑ์ 20)` | `/admin/audit` |
| `suspended` | `COUNT(status = 'suspended')` > 0 | warn | `<n> บัญชีถูกระงับอยู่` | `/admin/users?status=suspended` |
| `messages` | `contact_messages.status = 'new'` > 0 | warn | `ข้อความติดต่อใหม่ <n> ข้อความ` | `/admin/messages` |
| `owners` | เจ้าของ (ไม่นับ deleted) < 2 | warn | `มีเจ้าของระบบคนเดียว แนะนำให้มี 2 คน` | `/admin/users?role=admin` |
| `maintenance` | `settings.maintenance` | warn | `เว็บอยู่ในโหมดปิดปรับปรุง` | `/admin/settings` |

- เกณฑ์ล็อกอินล้มเหลว: `FAILED_LOGIN_ALERT = { window_hours: 24, threshold: 20 }` ใน `admin/dashboard.js` · เหตุผล: ระบบล็อกต่อบัญชีที่ 10 ครั้ง/15 นาที และต่อ IP ที่ 30 ครั้ง/15 นาที อยู่แล้ว คนพิมพ์ผิดปกติ 1–3 ครั้ง · เว็บขนาดนี้ 20 ครั้งต่อวันแปลว่ามีคนเดารหัสหรือมีปัญหาการล็อกอิน
- `count` มีเฉพาะ kind ที่เป็นตัวเลข (`failed_logins`, `suspended`, `messages`)

### 4.4 คิวรี (9 ตัว รันพร้อมกันด้วย `Promise.all`)
1. `systemSnapshot` (ในนั้นมีคิวรีฐานข้อมูลและ `listBackups` เดิม)
2. `daily_visits` ตั้งแต่วันแรกของช่วงก่อน (หรือวันแรกของกราฟ ถ้าเก่ากว่า) → visitors, trial_signups, per_day
3. `SELECT MIN(day) FROM daily_visits` → `tracking_since`
4. `users`: `SUM(CASE …)` ได้ new_members ช่วงนี้/ช่วงก่อน, suspended, owners ในคิวรีเดียว
5. `missions` (`deleted_at IS NULL`): count/ok ช่วงนี้/ช่วงก่อน ในคิวรีเดียว
6. `audit_log WHERE action IN ('sim.build','sim.start','auth.failed') AND at >= <เก่าสุดที่ต้องใช้> GROUP BY action` + `SUM(CASE …)` ช่วงนี้/ช่วงก่อน/24 ชม.
7. `audit_log WHERE action = 'role.change' ORDER BY id DESC LIMIT 5` (+ LEFT JOIN users สองครั้ง: ผู้ทำ, เป้าหมาย)
8. `audit_log WHERE action IN (<IMPORTANT_ACTIONS>) ORDER BY id DESC LIMIT 8` (+ LEFT JOIN users)
9. `contact_messages WHERE status = 'new'` + `getSettings` (2 ตัวเล็ก นับเป็นข้อเดียว)
- `SUM` บนแถวว่างได้ NULL → `COALESCE(…, 0)` ทุกตัว

### 4.5 กิจกรรมล่าสุด
`IMPORTANT_ACTIONS` (export จาก `admin/dashboard.js`) key = action, value = ข้อความไทยที่แสดง:

| action | label |
|---|---|
| `user.register` | สมัครสมาชิก |
| `user.suspend` | ระงับบัญชี |
| `user.ban` | แบนบัญชี |
| `user.unsuspend` | ยกเลิกการระงับ |
| `user.delete` | ลบบัญชี |
| `user.password` | เปลี่ยนรหัสผ่าน |
| `auth.google_link` | ผูกบัญชี Google |
| `role.change` | เปลี่ยนบทบาท |
| `invite.create` | สร้างรหัสเชิญ |
| `settings.update` | ตั้งค่าเว็บ |
| `backup.run` | สำรองข้อมูล |
| `backup.test` | ทดสอบกู้ข้อมูล |
| `backup.restore` | กู้คืนข้อมูล |
| `lesson.trash` | ลบบทเรียน |
| `mission.delete` | ลบภารกิจ |

- ไม่รวม `auth.failed` (summary มีอีเมลที่พิมพ์ผิด และแสดงใน "ความปลอดภัย" อยู่แล้ว), `sim.*`, `mission.save`, `user.profile`, `announce.*`, `message.*`, `lesson.create/restore`
- response **ไม่ส่ง `action`** ส่ง `label` แทน (หน้าเว็บห้ามแสดงโค้ด action ดิบ)

## 5. API contract

### 5.1 GET /api/v1/admin/dashboard?range=7d|30d|all
perm: `admin.access` + `dash.view` · ค่าเริ่มต้น `range=7d` · ไม่มี pagination (รายการตัดที่ 5/8 แถว)

response 200:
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
    { "kind": "backup", "severity": "warn", "text": "สำรองข้อมูลล่าสุดเกิน 26 ชม.", "link": "/admin/backups" },
    { "kind": "failed_logins", "severity": "bad", "count": 23, "text": "ล็อกอินล้มเหลว 23 ครั้งใน 24 ชม. (เกณฑ์ 20)", "link": "/admin/audit" },
    { "kind": "owners", "severity": "warn", "text": "มีเจ้าของระบบคนเดียว แนะนำให้มี 2 คน", "link": "/admin/users?role=admin" }
  ],
  "kpi": {
    "visitors": { "current": { "members": 120, "trials": 45 }, "previous": { "members": 100, "trials": 30 } },
    "new_members": { "current": { "count": 12 }, "previous": { "count": 9 } },
    "missions": { "current": { "count": 80, "ok": 52 }, "previous": { "count": 70, "ok": 40 } },
    "trial_signups": { "current": { "count": 5 }, "previous": { "count": 3 } }
  },
  "tracking_since": "2026-12-13",
  "per_day": [
    { "day": "2026-12-07", "members": 15, "trials": 4 },
    { "day": "2026-12-13", "members": 22, "trials": 9 }
  ],
  "funnel": { "sim_builds": 10, "sim_starts": 95, "saved": 80, "goal_ok": 52 },
  "security": {
    "failed_logins": { "current": 31, "previous": 12, "last_24h": 23, "threshold_24h": 20 },
    "role_changes": [
      { "id": 812, "at": "2026-12-12T09:30:00.000Z", "actor_name": "ดั๊ก", "target_name": "นก", "from_role": "member", "to_role": "admin" }
    ]
  },
  "recent": [
    { "id": 815, "at": "2026-12-13T02:10:00.000Z", "label": "ระงับบัญชี", "summary": "ระงับ นก · สแปม", "actor_name": "ดั๊ก" }
  ]
}
```

| ฟิลด์ | ความหมาย |
|---|---|
| `period.*` | วันไทย `YYYY-MM-DD` · `range=all` → `from` = วันที่ของ `users.created_at` เก่าสุด (ไม่มีผู้ใช้ = วันนี้) · `previous_from`, `previous_to` = null |
| `health` | ข้อ 4.1 · ครบ 6 รายการเสมอ เรียงตามตาราง · `status ∈ ok, warn, bad` |
| `todo` | ข้อ 4.3 · `severity ∈ warn, bad` · `count` มีเฉพาะบาง kind |
| `kpi.*.previous` | null เมื่อ `range=all` |
| `kpi.visitors` | ผลรวมของ `daily_visits.members` / `.trials` ในช่วง (นับรายวัน คนเดียวเข้า 3 วัน = 3) |
| `kpi.new_members` | `users.created_at` อยู่ในช่วง ทุกสถานะ (รวมบัญชีที่ลบภายหลัง) |
| `kpi.missions` | `missions.started_at` ในช่วง ไม่นับที่ลบ · `ok` = `result = 'ok'` · หน้าเว็บคำนวณ % เอง (`count = 0` → แสดง "–") |
| `kpi.trial_signups` | ผลรวม `daily_visits.trial_signups` = บัญชีที่สร้างขณะมี session guest ที่ยังไม่หมดอายุ (spec guest ข้อ 4.6) · อัตรา = `trial_signups.current.count / visitors.current.trials` คำนวณที่หน้าเว็บ |
| `tracking_since` | วันแรกที่มีแถวใน `daily_visits` · null = ยังไม่เคยนับ |
| `per_day` | ครบทุกวันของกราฟ (7, 30 หรือ 30 สำหรับ all) เรียงเก่า → ใหม่ · วันที่ไม่มีแถว = 0 |
| `funnel` | ช่วงนี้เท่านั้น · `sim_builds`/`sim_starts` = audit `sim.build`/`sim.start` · `saved`/`goal_ok` = ค่าเดียวกับ `kpi.missions.current` (มาจากคิวรีเดียวกัน ไม่ยิงซ้ำ) |
| `security.failed_logins` | `current`/`previous` = audit `auth.failed` ในช่วง (previous null เมื่อ all) · `last_24h` ไม่ขึ้นกับ range · `threshold_24h` = 20 |
| `security.role_changes` | audit `role.change` 5 แถวล่าสุด (ไม่ขึ้นกับ range) · `from_role`/`to_role` ∈ `member`, `admin`, `owner`, null (อ่าน JSON ไม่ได้) · `actor_name`/`target_name` null = ผู้ใช้ที่ลบแล้ว/ระบบ |
| `recent` | 8 แถวล่าสุดของ `IMPORTANT_ACTIONS` (ไม่ขึ้นกับ range) · `actor_name` null = ระบบ |

errors: 400 `VALIDATION` (`ช่วงเวลาต้องเป็น 7d, 30d หรือ all`) · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN` · 403 `TRIAL_NOT_ALLOWED` (session guest, spec guest) · 503 `MAINTENANCE` ไม่เกิด (ผู้ดูแลผ่านเสมอ)

### 5.2 GET /api/v1/admin/system (เพิ่มฟิลด์ ไม่ลบของเดิม)
perm: `dash.view` · ฟิลด์เดิมทั้งหมดคงอยู่ (`server`, `database`, `disk`, `ros`, `sim`, `backup`, `missions_24h`, `messages_new`) + เพิ่ม `health` (array เดียวกับ 5.1)

### 5.3 GET /api/v1/admin/dashboard/export.csv?range=7d|30d|all
perm: `admin.access` + `dash.view` · ไม่ใช่การเปลี่ยนข้อมูล จึงไม่เขียน audit (เหมือน `/admin/audit/export.csv`) · rate limit ไม่ต้องมี (ผู้ดูแลเท่านั้น คิวรีเท่ากับ dashboard)

headers:
```
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="dashboard-7d-2026-12-13.csv"
```
- body เริ่มด้วย UTF-8 BOM (`﻿`) ให้ Excel อ่านภาษาไทยถูก · ขึ้นบรรทัดด้วย `\r\n` · คั่นด้วย `,`
- ชื่อไฟล์เป็น ASCII เท่านั้น: `dashboard-<range>-<วันนี้ตามเวลาไทย>.csv`

ตัวอย่าง body (`range=7d`):
```
ช่วงเวลา,2026-12-07 ถึง 2026-12-13 (เวลาไทย)
เทียบกับ,2026-11-30 ถึง 2026-12-06

ตัวชี้วัด,ช่วงนี้,ช่วงก่อน
สมาชิกที่เข้าใช้ (รวมรายวัน),120,100
guest ที่เริ่มใช้,45,30
สมาชิกใหม่,12,9
ภารกิจที่บันทึก,80,70
ภารกิจที่ถึงเป้าหมายครบ,52,40
guest ที่สมัครระหว่างใช้,5,3
ล็อกอินล้มเหลว,31,12

วันที่,สมาชิกที่เข้าใช้,guest ที่เริ่มใช้,guest ที่สมัคร,สมาชิกใหม่,ภารกิจที่บันทึก,ภารกิจที่ถึงเป้าหมายครบ
2026-12-07,15,4,0,2,10,6
…
2026-12-13,22,9,1,3,14,9
```
(บรรทัดที่ 3 และบรรทัดก่อนหัวตารางรายวันเป็นบรรทัดว่างจริง)
- `range=all`: บรรทัด 1 = `ช่วงเวลา,ทั้งหมด ถึง 2026-12-13 (เวลาไทย)` · บรรทัด 2 = `เทียบกับ,ไม่มี` · คอลัมน์ "ช่วงก่อน" เป็นช่องว่าง
- ตารางรายวัน: ทุกวันตั้งแต่ `period.from` ถึง `period.to` เรียงเก่า → ใหม่ · ไม่เกิน 3660 แถว (เกินให้เริ่มที่ `to − 3659 วัน`) · สมาชิกใหม่และภารกิจต่อวันจัดกลุ่มด้วยวันไทยใน JS แบบเดียวกับ `per_day`
- **กัน CSV injection** (`backend/src/csv.js`): ค่าที่เป็น string และขึ้นต้นด้วย `=` `+` `-` `@` แท็บ หรือ `\r` ให้เติม `'` ข้างหน้า · string ที่มี `,` `"` `\r` `\n` ครอบด้วย `"` และ `"` → `""` · number ไม่เติมอะไร · null/undefined = ช่องว่าง
- ใช้ `csvCell` ตัวเดียวกันกับ `/admin/audit/export.csv` ด้วย (ตอนนี้ไม่กัน injection และ summary มีชื่อที่ผู้ใช้ตั้งเอง)

errors: 400 `VALIDATION` · 401 · 403 `FORBIDDEN` · 403 `TRIAL_NOT_ALLOWED`

## 6. ข้อมูล

### 6.1 ตาราง `daily_visits` (ใหม่, migration 006)

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| `day` | TEXT PRIMARY KEY `CHECK (length(day) = 10)` | วันตามปฏิทินไทย `YYYY-MM-DD` (เป็นป้ายวันที่ ไม่ใช่ timestamp) |
| `members` | INTEGER NOT NULL DEFAULT 0 `CHECK (members >= 0)` | บัญชีที่ใช้งานในวันนั้น (ทุกบทบาท นับครั้งแรกของวันต่อบัญชี) |
| `trials` | INTEGER NOT NULL DEFAULT 0 `CHECK (trials >= 0)` | session guest ที่สร้างสำเร็จในวันนั้น |
| `trial_signups` | INTEGER NOT NULL DEFAULT 0 `CHECK (trial_signups >= 0)` | บัญชีใหม่ที่สร้างขณะมี session guest ที่ยังไม่หมดอายุ |

- ไม่มี IP, user id หรือ token · ไม่มีข้อมูลรายบุคคล · index = PK อย่างเดียว
- เขียน: `bumpDailyVisit(db, field, day = thaiDay())` ใน `db/visits.js` คำสั่งเดียว
  `INSERT INTO daily_visits (day, <field>) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET <field> = daily_visits.<field> + 1`
  `field` ต้องอยู่ใน `['members', 'trials', 'trial_signups']` (ชื่อคอลัมน์แทรกเข้า SQL จึงต้อง whitelist) ไม่อย่างนั้น throw
- ใครเขียน: `members` ← `auth/sessions.js userForToken` (รอบนี้) · `trials`, `trial_signups` ← ระบบ guest (spec guest)
- ใครอ่าน: `admin/dashboard.js` (dashboard + CSV)
- เก็บถาวร (เป็นตัวเลขรวม) · อยู่ใน `RESTORE_TABLES` เหมือน `lesson_views` · ไฟล์สำรองก่อน 006 ไม่มีตารางนี้ → กู้คืนได้ ได้ตารางว่าง (ข้อ 6.4)

### 6.2 การนับสมาชิก (`userForToken`)
แทนที่ `UPDATE users SET last_seen_at = ? WHERE id = ?` เดิมด้วย:
1. `UPDATE users SET last_seen_at = ? WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)` พารามิเตอร์ตัวที่ 3 = `thaiDayStartIso(thaiDay(now))`
2. ถ้า `changes === 1` → `bumpDailyVisit(db, 'members', thaiDay(now))`
3. ถ้า `changes === 0` → `UPDATE users SET last_seen_at = ? WHERE id = ?` (พฤติกรรมเดิม)
- request พร้อมกันสองตัวตอนเที่ยงคืน: Postgres (READ COMMITTED) ตรวจ WHERE ใหม่หลังได้ row lock → ตัวที่สองได้ 0 แถว · SQLite เขียนทีละคำสั่ง → นับครั้งเดียวทั้งสองฐาน
- WS ตรวจ session ทุก 5 วินาทีผ่าน `userForToken` เหมือนเดิม จึงนับคนที่เปิดคอนโซลค้างข้ามเที่ยงคืนด้วย (ตั้งใจ)

### 6.3 index ใหม่ `audit_action_at ON audit_log (action, at)`
สำหรับคิวรี 6–8 ในข้อ 4.4 · `audit_log` ยัง append-only (index ไม่ขัดกับ trigger)

### 6.4 Postgres: `backend/migrations/postgres/006_daily_visits.sql` (ไฟล์ใหม่ ห้ามแก้ 001–005)
```sql
-- Owner dashboard (2026-12-13): per-day visit counters (Thai calendar day, totals only:
-- no IP, user id or token) and an index for dashboard audit lookups. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
CREATE TABLE IF NOT EXISTS daily_visits (
  day TEXT PRIMARY KEY CHECK (length(day) = 10),
  members INTEGER NOT NULL DEFAULT 0 CHECK (members >= 0),
  trials INTEGER NOT NULL DEFAULT 0 CHECK (trials >= 0),
  trial_signups INTEGER NOT NULL DEFAULT 0 CHECK (trial_signups >= 0)
);
CREATE INDEX IF NOT EXISTS audit_action_at ON audit_log (action, at);
ALTER TABLE daily_visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON daily_visits FROM PUBLIC;
COMMIT;
```
- อ้าง schema `mbot2` ตรงๆ (เทสแทนที่ด้วย schema ชั่วคราว) · RLS + REVOKE ตามแบบ 002/005
- `assertSchemaCurrent(db)` เพิ่มรายการที่ 3: ไม่พบ `daily_visits.trials` → throw
  `ฐานข้อมูล Supabase ยังไม่มีตาราง daily_visits: ต้องรัน migration 006 ก่อน (backend/migrations/postgres/006_daily_visits.sql)`

### 6.5 SQLite: `src/db/schema.sql`
- เพิ่ม `CREATE TABLE IF NOT EXISTS daily_visits (...)` นิยามเดียวกับ Postgres
- เพิ่ม `CREATE INDEX IF NOT EXISTS audit_action_at ON audit_log(action, at);` (ปลอดภัยกับฐานเก่าเพราะคอลัมน์มีอยู่แล้ว)
- ไม่ต้องแก้ `additions` ใน `db/index.js` (ไม่มีคอลัมน์ใหม่ในตารางเดิม)

### 6.6 ระบบสำรองข้อมูล (`system/backups.js`)
- `RESTORE_TABLES` เพิ่ม `'daily_visits'` (ท้ายรายการ)
- เปลี่ยนชื่อ `NEW_MISSION_TABLES` → `OPTIONAL_TABLES` และเพิ่ม `'daily_visits'` → ไฟล์สำรองที่ไม่มีตารางนี้กู้คืนได้ (ได้ตารางว่าง)

## 7. โครงไฟล์

### backend
| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `src/system/health.js` (ใหม่) | service | `systemSnapshot`, `healthItems`, ค่าคงที่เกณฑ์ |
| `src/system/routes.js` | route | `/admin/system` เรียก `systemSnapshot` + `healthItems` (ลบโค้ดที่ย้ายออก) |
| `src/db/visits.js` (ใหม่) | repo | `thaiDay`, `thaiDayStartIso`, `addDays`, `bumpDailyVisit`, `dailyVisitsSince`, `trackingSince` |
| `src/auth/sessions.js` | repo | นับสมาชิก (ข้อ 6.2) |
| `src/admin/dashboard.js` | service | เขียนใหม่ตามข้อ 4–5 + `dashboardCsv` · export `FAILED_LOGIN_ALERT`, `IMPORTANT_ACTIONS` |
| `src/admin/routes.js` | route | รับ `store`, `backupDir` เพิ่ม · route CSV |
| `src/app.js` | composition | ส่ง `store`, `backupDir` ให้ `createAdminRouter` |
| `src/csv.js` (ใหม่) | shared (ระดับเดียวกับ `http.js`) | `csvCell(value)`, `csvLine(cells)` |
| `src/db/audit.js` | repo | `auditCsv` ใช้ `csvCell` จาก `csv.js` (ลบตัวเดิม) |
| `src/db/schema.sql`, `src/db/postgres.js`, `src/system/backups.js` | db | ข้อ 6 |
| `migrations/postgres/006_daily_visits.sql` (ใหม่) | migration | ข้อ 6.4 |

### frontend
| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `src/lib/format.js` | lib | `resultInfo(key)` (fallback `{ label: key ?? 'ไม่ทราบ', tone: 'gray', color: 'var(--ink-3)' }`) · `fmtDelta(current, previous)` |
| `src/features/admin/HealthStrip.jsx` (ใหม่) | features | แถบ 6 จุด ลิงก์ไป `/admin/system` |
| `src/features/admin/VisitsChart.jsx` (ใหม่) | features | แท่งซ้อนสมาชิก/guest (CSS bar แบบ `Chart` เดิม) |
| `src/pages/admin/Dashboard.jsx` | pages | เขียนใหม่ตามลำดับเนื้อหาข้อ 1 + ปุ่มส่งออก CSV |
| `src/pages/admin/SystemPages.jsx` | pages | `SystemStatus` แสดงการ์ดจาก `d.health` (ลบการคำนวณเกณฑ์ในหน้า) |
| `src/pages/console/Control.jsx`, `src/pages/console/MissionDetail.jsx`, `src/features/missions/HistoryList.jsx` | pages/features | ใช้ `resultInfo` แทน `RESULT[...]` |
| `src/styles/components.css` | styles | class ของ health strip และแท่งซ้อน (ใช้ tokens เท่านั้น) |

## 8. สถานะของหน้าจอ (`/admin`)

| สถานะ | แสดง |
|---|---|
| loading | Skeleton: แถบสุขภาพ 1 แถว (สูง 56) + KPI 4 ช่อง (สูง 110) |
| error | `ErrorNotice` + ปุ่มลองใหม่ (ไม่มีส่วนอื่น) |
| ไม่มีสิทธิ์ | guard `dash.view` เดิม (หน้า 403 + "ไปหน้าที่เข้าได้") |
| ยังไม่มีข้อมูลคนเข้า (`tracking_since` null) | กราฟแสดงข้อความ `ยังไม่มีข้อมูลคนเข้า เริ่มนับหลังอัปเดตนี้` แทนแท่ง |
| มีข้อมูลบางส่วน | ใต้กราฟ: `เริ่มนับ <วันที่ไทย ของ tracking_since>` |
| ไม่มีเรื่องค้าง | `Notice tone="go"` `ไม่มีเรื่องค้าง` |
| ROS ไม่เชื่อม / ไม่มีซิม | จุด `ros` แดง / `sim` เขียว ตาม `health` · หน้าไม่พัง (บั๊ก ก) |
| `range=all` | KPI ไม่มีบรรทัดเทียบ · กราฟหัวข้อ `คนเข้าต่อวัน (30 วันล่าสุด)` |
| ไม่มีการเปลี่ยนบทบาท / กิจกรรม | `ยังไม่มีการเปลี่ยนบทบาท` / `ยังไม่มีกิจกรรมสำคัญ` |

ข้อความบนหน้า:
- หัว: `Dashboard` · คำโปรย `สุขภาพระบบ ความปลอดภัย และการใช้งาน` · Segmented ช่วงเวลา `7 วัน / 30 วัน / ทั้งหมด` · ปุ่ม `ส่งออก CSV` (เป็น `<a href="/api/v1/admin/dashboard/export.csv?range=…" download>` ไม่ต้องใช้ fetch)
- แถบสุขภาพ: แต่ละจุด = จุดสี + ชื่อ + คำสถานะ (`ปกติ` / `ควรตรวจ` / `มีปัญหา`) ไม่ใช้สีอย่างเดียว · `title` = `text` · ทั้งแถบเป็น `<Link to="/admin/system">` เดียว `aria-label="สถานะระบบ: <สรุป> · ดูรายละเอียด"`
- KPI: `คนเข้า` (ค่า = members + trials, hint `สมาชิก <m> · guest <t>`), `สมาชิกใหม่`, `ภารกิจ` (hint `สำเร็จ <pct>%` หรือ `สำเร็จ –`), `guest ที่สมัคร` (hint `<pct>% ของ guest`) · บรรทัดเทียบใช้ `fmtDelta`
- `fmtDelta(current, previous)`: previous null → null (ไม่แสดง) · previous 0 และ current 0 → `เท่าเดิม` · previous 0 และ current > 0 → `ใหม่ (ช่วงก่อนไม่มี)` · อื่นๆ → `▲ 20% จากช่วงก่อน` / `▼ 15% จากช่วงก่อน` / `เท่าเดิม` (ปัดเป็นจำนวนเต็ม)
- ลำดับการใช้ซิม: 4 ขั้น `Build → รันซิม → บันทึก → ถึงเป้าหมายครบ` พร้อมตัวเลขและ % เทียบขั้นก่อน (ขั้นก่อนเป็น 0 → `–`)
- ความปลอดภัย: `ล็อกอินล้มเหลว <current>` + fmtDelta + `24 ชม. ล่าสุด <last_24h> (เกณฑ์ <threshold_24h>)` · รายการเปลี่ยนบทบาท `<target_name ?? 'ผู้ใช้ที่ลบแล้ว'>: <ROLE_LABEL[from]> → <ROLE_LABEL[to]>` + `<actor_name ?? 'ระบบ'> · <fmtRelative>`
- กิจกรรมล่าสุด: Pill = `label` · ข้อความ = `summary` · บรรทัดเล็ก = `<actor_name ?? 'ระบบ'> · <fmtRelative>` · ลิงก์ `ดูทั้งหมด` → `/admin/audit`
- จอ 360px: ใช้ grid เดิม (`g4`, `g2 stack-m`) · แถบสุขภาพตัดเป็น 3 คอลัมน์ × 2 แถว

## 9. ความปลอดภัย

- สิทธิ์ตรวจที่ server: `admin.access` (router) + `dash.view` ทั้ง JSON และ CSV · session guest ได้ 403 `TRIAL_NOT_ALLOWED`
- input: `range` ต้องอยู่ใน `7d, 30d, all` → ไม่อย่างนั้น 400 · ไม่มี input อื่น · `bumpDailyVisit` whitelist ชื่อคอลัมน์
- ไม่เปลี่ยนข้อมูล → ไม่เขียน audit (การนับ `daily_visits` เป็นตัวเลขรวม ไม่ใช่การกระทำของผู้ดูแล)
- ข้อมูลส่วนบุคคล: `daily_visits` ไม่มี IP/ไอดี · `recent` ไม่รวม `auth.failed` (summary มีอีเมลที่คนพิมพ์) · `security.role_changes` ส่งแค่ชื่อที่แสดง
- CSV injection: ข้อ 5.3 ใช้กับทั้ง dashboard และ audit CSV
- ความปลอดภัยของหุ่น: ไม่แตะ ROS/ซิม · `health` อ่าน `store.health()` และ `runner.state()` เท่านั้น (ไม่เรียก service ไม่ spawn process)

## 10. เกณฑ์ว่าเสร็จ

### backend (`cd backend && npm test` ผ่านทั้งหมด จาก baseline 273 tests / 272 pass / 1 skip)
1. `test/health.test.js` (ใหม่) · `healthItems` ทุกแถวในตารางข้อ 4.1: backup อายุ 25 ชม. = ok, 26 ชม. = warn, ไม่มี = warn, ล้มเหลว = bad · disk 16% ok / 15% warn / 5% bad / null warn · ros ไม่เชื่อม = bad · sim error = warn · คืน 6 รายการเรียงตาม key
2. `test/visits.test.js` (ใหม่) · `thaiDay('2026-12-12T17:00:00.000Z') === '2026-12-13'` และ `thaiDay('2026-12-12T16:59:59.999Z') === '2026-12-12'` · `thaiDayStartIso('2026-12-13') === '2026-12-12T17:00:00.000Z'` · `bumpDailyVisit` เพิ่มทีละ 1 · field นอก whitelist throw
3. `userForToken` เรียกสองครั้งในวันเดียว → `members` = 1 · ตั้ง `last_seen_at` เป็นเมื่อวาน (เวลาไทย) แล้วเรียกอีก → 2 · ผู้ใช้สองคน → นับแยก
4. dashboard: ฟิลด์ระดับบนตรงตามตัวอย่าง 5.1 และ **ไม่มี** `sim`, `lessons`, `worlds`, `lesson_completion`, `members_total`, `online`, `results` · `range=all` → `previous` null ทุก KPI · `per_day.length` 7/30/30 · `range=1y` → 400
5. todo (ข): ผู้ใช้ `suspended` 1 + `banned` 1 → `count` = 1 และ link `/admin/users?status=suspended` · ไม่มี suspended → ไม่มี kind นี้
6. todo `failed_logins`: เขียน audit `auth.failed` 19 แถวใน 24 ชม. → ไม่มี · 20 แถว → มี `count: 20`, severity `bad` · แถวเก่ากว่า 24 ชม. ไม่นับ
7. todo `backup`/`disk`/`sim_failed` มาจาก `health` (เทสด้วย runner ที่ `state().error` มีค่า และไม่มี backup)
8. `recent` ไม่มีคีย์ `action` · มี `label` ไทย · ไม่มีแถว `auth.failed` หรือ `sim.start` แม้จะเป็นแถวล่าสุด
9. `security.role_changes` หลัง `POST /admin/users/:id/role` → `from_role: 'member'`, `to_role: 'admin'`, `target_name` ถูก
10. `/admin/system` ยังมีฟิลด์เดิมครบ + `health` ยาว 6
11. CSV: status 200 · header ตามข้อ 5.3 · body ขึ้นต้น `﻿` · มี `\r\n` · บรรทัดหัว KPI และหัวรายวันตรงตัวอย่าง · 7 แถวรายวันเมื่อ `range=7d` · ผู้ใช้ชื่อ `=HYPERLINK("x")` → ใน audit CSV กลายเป็น `"'=HYPERLINK(""x"")"` · member → 403 · ไม่ล็อกอิน → 401
12. `test/csv.test.js` (ใหม่) · `csvCell` กับ `=1+1`, `+1`, `-1`, `@a`, `\tx`, `a,b`, `a"b`, `42`, `-5` (number ไม่เติม `'`), null
13. Postgres (`test/postgres.test.js`, ข้ามได้เมื่อไม่มี `MBOT2_TEST_DATABASE_URL`): ก่อนรัน 006 `assertSchemaCurrent` reject `/migration 006/` · รัน 006 สองรอบได้ · upsert `bumpDailyVisit` ทำงาน · `/admin/dashboard?range=all` ตอบ 200
14. backup: ไฟล์สำรองที่ไม่มี `daily_visits` กู้คืนได้ (`test/backup-migrations.test.js`)

### frontend (`cd frontend && npm run check` ผ่าน · `npm run test:e2e` ผ่าน · ไม่มี lint warning ใหม่ และแก้ warning ในไฟล์ที่แตะ)
1. `src/pages/admin/Dashboard.test.jsx` (ใหม่, mock `api`): render ตัวอย่าง 5.1 ได้ · health ที่ `ros` = bad ไม่พัง (บั๊ก ก) · `todo: []` แสดง `ไม่มีเรื่องค้าง` · `range=all` (`previous: null`) ไม่แสดงบรรทัดเทียบ · `tracking_since: null` แสดงข้อความว่าง · ไม่มีข้อความ `role.change`/`user.suspend` ใน DOM · ลิงก์ CSV มี `range` ตามที่เลือก
2. `src/lib/format.test.js`: `resultInfo('weird').label === 'weird'` · `resultInfo(null).label === 'ไม่ทราบ'` · `fmtDelta` ทุกกรณีในข้อ 8
3. `SystemStatus` แสดงการ์ดจาก `health` (เทสสั้นใน `Dashboard.test.jsx` หรือไฟล์ใหม่ `SystemPages.test.jsx`)
4. `grep -rn "RESULT\[" frontend/src --include=*.jsx | grep -v test` ไม่เหลือ

### QA
- ตรวจ diff ทั้งหมดรอบเดียว (sonnet) · แตะ migration → ตามกติกาใช้ `model: opus`

## 11. เรื่องที่ต้องให้ผู้ใช้ตัดสิน

1. **KPI "guest ที่สมัครจริงภายหลัง" วัดได้แค่บางส่วน** · ระบบ guest ไม่เก็บตัวตน จึงรู้แค่ "สมัครระหว่างที่ session guest ยังไม่หมด (≤ 2 ชม.) ในเบราว์เซอร์เดียวกัน"
   - ก. **นับเฉพาะระหว่าง session (แนะนำ)**: ใช้คุกกี้ guest ที่จำเป็นอยู่แล้ว ไม่ต้องขอความยินยอมคุกกี้ · ตัวเลขต่ำกว่าจริง (คนที่กลับมาสมัครวันหลังไม่ถูกนับ)
   - ข. เพิ่มคุกกี้ `tried=1` อายุ 30 วันหลังจบ session guest: นับได้ครบกว่า แต่เป็นคุกกี้เชิงสถิติ → ต้องผูกกับหมวด analytics ในแบนเนอร์ PDPA และตั้งเมื่อยอมรับเท่านั้น · เพิ่มงานฝั่ง consent
   - ค. ไม่แสดง KPI นี้ แทนด้วย "สมาชิกใหม่ที่เคยใช้ guest" ไม่ได้ (ไม่มีข้อมูล) → ช่องที่ 4 เปลี่ยนเป็นอย่างอื่น เช่น "ภารกิจต่อสมาชิกที่ active"
   - spec นี้เขียนตามทาง ก
2. **สิทธิ์ส่งออก CSV** ใช้ `dash.view` (ข้อ 3.4) · ถ้าต้องการให้เฉพาะคนที่มี `data.delete` ให้แจ้ง (แก้แค่ 1 บรรทัด)
3. **todo บัญชีถูกระงับ** นับเฉพาะ `suspended` ไม่นับ `banned` (บั๊ก ข) · ถ้าอยากเห็นบัญชีแบนด้วย จะแยกเป็น todo อีกบรรทัดลิงก์ `status=banned`
4. **เกณฑ์ล็อกอินล้มเหลว 20 ครั้ง/24 ชม.** อยู่ในโค้ด · ถ้าต้องการค่าอื่นแจ้งได้ ไม่กระทบ contract

## 12. ความเสี่ยง

- `PRAGMA quick_check` (SQLite) รันทุกครั้งที่เปิด dashboard · ฐานใหญ่อาจช้า · ตอนนี้ไฟล์เล็ก · ถ้าช้าค่อยเปลี่ยนเป็น cache 30 วินาทีใน `systemSnapshot`
- KPI "คนเข้า" เป็นผลรวมรายวัน ไม่ใช่คนไม่ซ้ำ · ป้ายบนหน้าต้องบอก (`รวมรายวัน`) ไม่อย่างนั้นอ่านผิด
- ข้อมูล `daily_visits` เริ่มนับวันที่ deploy · ช่วงก่อนของสัปดาห์แรกจะเป็น 0 ทั้งหมด (หน้าแสดง `ใหม่ (ช่วงก่อนไม่มี)`)
- ช่วงนี้รวมวันนี้ที่ยังไม่จบ จึงมักต่ำกว่าช่วงก่อนเล็กน้อยตอนเช้า (ยอมรับ ตามแบบ dashboard ทั่วไป)
- `userForToken` มีคำสั่ง UPDATE แบบมีเงื่อนไขเพิ่มต่อ request (เท่าเดิม 1 คำสั่งในกรณีปกติ + 1 คำสั่งครั้งแรกของวัน)

## 13. ลำดับงานระหว่าง 2 spec

1. **spec นี้ก่อน** (plan `2026-12-13-owner-dashboard.md`): สร้าง `daily_visits` (migration 006) และ `bumpDailyVisit` · คอลัมน์ `trials`, `trial_signups` มีแต่ยังเป็น 0 · dashboard แสดง guest = 0 ได้ถูกต้อง
2. **spec guest ตามมา** (plan `2026-12-13-guest-trial-tour.md`): เรียก `bumpDailyVisit(db, 'trials' | 'trial_signups')` · migration 007 (`users.tour_done_at`)
- งาน UI ของทั้งสอง spec ทำขนานกันได้ตั้งแต่ contract อนุมัติ · งาน backend ต้องเรียงเพราะแตะ `db/schema.sql`, `db/postgres.js`, `auth/sessions.js`, `test/postgres.test.js` ร่วมกัน
- ถ้าผู้ใช้อยากทำ guest ก่อน ต้องสลับเลข migration (guest = 006) และย้าย `db/visits.js` ไปอยู่ใน plan guest
