# Dashboard เจ้าของระบบ รอบ 2: ลำดับการใช้ซิม · กราฟคนเข้าแบบเจาะลง · กิจกรรมสำคัญ

> วันที่ 2026-12-13 · branch `feature/admin-dashboard` · สถานะ: **รออนุมัติ**
> ต่อยอดจาก `2026-12-13-owner-dashboard-design.md` (รอบ 1, QA ผ่านแล้ว) · ไฟล์รอบ 1 ไม่แก้ ถ้าขัดกันให้ยึดฉบับนี้
> contract กลาง: `docs/api.md` หัวข้อ "Dashboard รอบ 2 (2026-12-13)"

## 0. หลักของรอบนี้
**ต้องมองง่าย และใช้ภาษาที่คนทั่วไปเข้าใจ**
- ไม่ใช้ศัพท์เทคนิค ไม่โชว์รหัสภาษาอังกฤษดิบ (เช่น `auth.failed`, `sim.start`) บนหน้าจอ
- ทุกส่วนมี **หัวข้อสั้น + คำอธิบายหนึ่งบรรทัด** (ข้อความทุกจุดกำหนดไว้ในข้อ 6 builder ห้ามแต่งเอง)
- รายการที่ตัดให้สั้นต้องมีลิงก์ "ดูทั้งหมด" ไปหน้าที่กรองไว้แล้วเสมอ
- กว้าง 360px ใช้ได้ · ใช้คีย์บอร์ดได้ · ใช้ค่าจาก `styles/tokens.css` เท่านั้น · ไม่เพิ่ม dependency (กราฟเขียนเองด้วย div/button)

## 1. เป้าหมาย
1. **ลำดับการใช้ซิม** นับเป็น "คน" (ตัวใหญ่) และ "ครั้ง/ภารกิจ" (ตัวเล็ก) + หน้าใหม่ `/admin/sim-usage` ดูรายคน
2. **กราฟคนเข้า** มีปุ่มของตัวเอง [วัน | เดือน | ปี] + ◀ ▶ เจาะลงได้ (ปี → เดือน → วัน) แยกจากช่วงเวลาของหน้า
3. **การ์ดกิจกรรมสำคัญ** รวมการ์ดความปลอดภัยกับกิจกรรมล่าสุด มีแท็บ ยุบแถวล็อกอินล้มเหลวที่ซ้ำ ไม่โชว์ IP
4. **หน้า Audit** กรองตามกลุ่มได้ อ่านตัวกรองจาก URL และแสดงชื่อการกระทำเป็นภาษาไทย

## 2. ไม่ทำในรอบนี้
- ไม่มี migration และไม่เพิ่ม index (index เดิม `audit_action_at (action, at)` กับ `missions_user_started` พอ · ถ้าวันหน้าช้า ค่อยเพิ่ม `audit_log (action, actor_id, at)` เป็น migration 008)
- ไม่มี CSV รายคนของหน้า sim-usage (การส่งออกข้อมูลรายบุคคลเป็นสิทธิ์ `data.delete` ต้องออกแบบแยก)
- ไม่นับ "คนไม่ซ้ำทั้งเดือน/ปี" ในกราฟคนเข้า (ตาราง `daily_visits` เก็บเป็นรายวัน จึงทำได้แค่รวมรายวัน)
- ไม่แก้หน้า `/admin/activity` (API เดิม) และไม่แปลไทยให้ `target_type`, ค่าก่อน/หลัง (JSON) ในหน้า Audit
- ไม่แตะ auth, session, ความลับ, ROS หรือซิม (อ่านอย่างเดียวทั้งหมด)

## 3. ทางเลือกที่พิจารณา
| เรื่อง | ทางที่เลือก | ทางที่ไม่เลือก + เหตุผล |
|---|---|---|
| ข้อมูลกราฟเจาะลง | endpoint ใหม่ `GET /admin/dashboard/visits` รวมเดือน/ปีที่ server | (ก) ส่งรายวันทั้งหมดใน `/admin/dashboard` แล้วรวมที่หน้าเว็บ: payload โตตามอายุระบบ และ CSV ต้องรวมซ้ำอีกที่ · (ข) เพิ่ม `unit` ใน `/admin/dashboard`: ทุกครั้งที่กด ◀ ▶ ต้องโหลดสุขภาพระบบใหม่ |
| ตารางรายคน | endpoint ใหม่ `GET /admin/sim-usage` สิทธิ์ `data.view` | ใส่ใน `/admin/dashboard`: สิทธิ์ปนกัน (`dash.view` ไม่ควรเห็นรายคน) และต้องแบ่งหน้า |
| กิจกรรมสำคัญ | ฝังใน `/admin/dashboard` ครบ 4 แท็บ (แท็บละ ≤ 8 แถว) | endpoint แยกต่อแท็บ: ต้องยิงใหม่ทุกครั้งที่สลับแท็บ ข้อมูลน้อยจึงไม่คุ้ม |
| ชื่อไทยของการกระทำ | map เดียวที่ backend (`admin/actions.js`) ส่ง `label` มาใน API | map ซ้ำที่หน้าเว็บ: สองที่ต้องตรงกันตลอด |
| ยุบล็อกอินล้มเหลว | ยุบที่ backend จาก 200 แถวล่าสุดของแท็บ | ยุบที่หน้าเว็บ: ต้องส่ง IP ดิบไปหน้าเว็บ ผิดหลัก "ไม่โชว์ IP" |

## 4. API contract
prefix `/api/v1` · ทุก endpoint อ่านอย่างเดียว **ไม่เขียน audit** · ต้อง `admin.access` + perm ที่ระบุ · guest ได้ `403 TRIAL_NOT_ALLOWED` · ไม่ล็อกอิน `401 UNAUTHENTICATED` · ไม่มีสิทธิ์ `403 FORBIDDEN`
วัน = ปฏิทินไทย UTC+7 (`YYYY-MM-DD`) · เวลา `at` = ISO 8601 UTC · ช่วง `range` ใช้กติกาเดิมของรอบ 1 (`resolvePeriod`, `bounds`)

### 4.1 GET /admin/dashboard?range=7d|30d|all (แก้ shape) · perm `dash.view`
ฟิลด์ที่ **คงเดิม**: `range, period, health, todo, kpi, tracking_since`
ฟิลด์ที่ **ตัดออก**: `per_day` (กราฟไปใช้ 4.2), `funnel` (แทนด้วย `sim_usage`), `security` (แยกเป็น `failed_logins` + แท็บความปลอดภัย), `recent` (แทนด้วย `activity`)
ฟิลด์ **ใหม่**:
```json
{
  "todo": [
    { "kind": "failed_logins", "severity": "bad", "count": 23, "text": "ล็อกอินล้มเหลว 23 ครั้งใน 24 ชม. (เกณฑ์ 20)", "link": "/admin/audit?action=auth.failed" }
  ],
  "sim_usage": {
    "steps": [
      { "key": "build", "people": 6,  "count": 10 },
      { "key": "start", "people": 18, "count": 95 },
      { "key": "save",  "people": 15, "count": 80 },
      { "key": "goal",  "people": 11, "count": 52 }
    ]
  },
  "failed_logins": { "current": 31, "previous": 12, "last_24h": 23, "threshold_24h": 20 },
  "activity": {
    "all":      { "total": 57, "link": "/admin/audit?group=important&from=2026-12-06T17:00:00.000Z", "items": [] },
    "security": { "total": 33, "link": "/admin/audit?group=security&from=2026-12-06T17:00:00.000Z", "items": [
      { "id": 902, "at": "2026-12-13T03:12:00.000Z", "first_at": "2026-12-13T03:01:00.000Z", "label": "เข้าสู่ระบบไม่สำเร็จ",
        "summary": "เข้าสู่ระบบไม่สำเร็จ 5 ครั้ง · บัญชี so•••@gmail.com", "actor_name": null, "count": 5, "failed": true },
      { "id": 812, "at": "2026-12-12T09:30:00.000Z", "first_at": "2026-12-12T09:30:00.000Z", "label": "เปลี่ยนบทบาท",
        "summary": "เปลี่ยนบทบาท นก: สมาชิก → ผู้ดูแล", "actor_name": "ดั๊ก", "count": 1, "failed": false }
    ] },
    "users":    { "total": 20, "link": "/admin/audit?group=users&from=2026-12-06T17:00:00.000Z", "items": [] },
    "system":   { "total": 4,  "link": "/admin/audit?group=system&from=2026-12-06T17:00:00.000Z", "items": [] }
  }
}
```
| ฟิลด์ | กฎ |
|---|---|
| `todo[failed_logins].link` | เปลี่ยนจาก `/admin/audit` เป็น `/admin/audit?action=auth.failed` (อย่างอื่นเหมือนรอบ 1) |
| `sim_usage.steps[]` | ครบ 4 ขั้น เรียง `build, start, save, goal` เสมอ · เฉพาะช่วงนี้ (ไม่มีช่วงก่อน) · ที่มาดูข้อ 5.1 |
| `failed_logins` | ย้ายจาก `security.failed_logins` ค่าเหมือนเดิมทุกตัว · `previous` null เมื่อ `all` |
| `activity.<tab>` | tab ∈ `all, security, users, system` ครบ 4 เสมอ · กรองตาม `range` (ใช้ `bounds().curStart` ถึง `curEnd`) |
| `activity.<tab>.total` | จำนวนแถว audit **ดิบ** ในช่วงนี้ของกลุ่มนั้น (ไม่ยุบ) = จำนวนที่หน้า Audit จะเห็นเมื่อกดลิงก์ |
| `activity.<tab>.link` | `/admin/audit?group=<important\|security\|users\|system>` + `&from=<thaiDayStartIso(period.from)>` (ไม่มี `from` เมื่อ `range=all`) · `all` ใช้ `group=important` |
| `activity.<tab>.items[]` | ≤ 8 แถว ใหม่ → เก่า หลังยุบ (ข้อ 5.3) · `label` ไทยจาก `ACTION_LABELS` · **ไม่มีฟิลด์ `action`, `ip`** · `actor_name` null = ระบบ/ไม่ทราบ/ไม่ได้ล็อกอิน · `count` ≥ 1 · `failed` = true เฉพาะแถวล็อกอินล้มเหลว · `id`, `at` = แถวใหม่สุดของกลุ่ม · `first_at` = แถวเก่าสุดของกลุ่ม |
| แถว `role.change` | `summary` สร้างใหม่ที่ server = `เปลี่ยนบทบาท <ชื่อเป้าหมาย>: <บทบาทเดิม> → <บทบาทใหม่>` (บทบาทไทย: สมาชิก/ผู้ดูแล/เจ้าของ/ไม่ทราบ · ชื่อ null = "ผู้ใช้ที่ลบแล้ว") แทนการ์ด "เปลี่ยนบทบาทล่าสุด" เดิม |
| แถวอื่น | `summary` = `audit_log.summary` เดิม |

errors: 400 `VALIDATION` · 401 · 403 `FORBIDDEN` / `TRIAL_NOT_ALLOWED`

### 4.2 GET /admin/dashboard/visits?unit=day|month|year&at= (ใหม่) · perm `dash.view`
| unit | `at` | แท่ง (`buckets`) | ค่าเริ่มต้น |
|---|---|---|---|
| `day` | `YYYY-MM` | วันละแท่ง ทุกวันของเดือนนั้น (28–31) | เดือนปัจจุบัน (ไทย) |
| `month` | `YYYY` | เดือนละแท่ง 12 แท่ง | ปีปัจจุบัน (ไทย) |
| `year` | ไม่ใช้ (ส่งมาก็ไม่สนใจ) | ปีละแท่ง ตั้งแต่ปีของ `tracking_since` (null = ปีนี้) ถึงปีนี้ | – |
ไม่ส่ง `unit` = `day` + เดือนปัจจุบัน (มุมมองเริ่มต้น) · ไม่มี pagination
```json
{
  "unit": "day",
  "at": "2026-12",
  "tracking_since": "2026-12-05",
  "prev_at": "2026-11",
  "next_at": null,
  "up": { "unit": "month", "at": "2026" },
  "buckets": [
    { "key": "2026-12-01", "members": 0,  "trials": 0, "weekend": false, "before_tracking": true,  "future": false },
    { "key": "2026-12-06", "members": 14, "trials": 3, "weekend": true,  "before_tracking": false, "future": false },
    { "key": "2026-12-31", "members": 0,  "trials": 0, "weekend": false, "before_tracking": false, "future": true }
  ],
  "summary": {
    "total": 412, "counted_days": 9, "avg_per_day": 45.8,
    "max": { "key": "2026-12-11", "total": 61 },
    "previous": { "at": "2026-11", "total": 0, "avg_per_day": null }
  }
}
```
| ฟิลด์ | กฎ |
|---|---|
| `buckets[].key` | `YYYY-MM-DD` / `YYYY-MM` / `YYYY` ตาม unit · เรียงเก่า → ใหม่ · ครบทุกช่อง (ไม่มีข้อมูล = 0) |
| `members`, `trials` | ผลรวมจาก `daily_visits` ของวันในช่องนั้น (เดือน/ปี = **ผลรวมรายวัน** ไม่ใช่คนไม่ซ้ำ) |
| `weekend` | `unit=day` เท่านั้น: วันเสาร์/อาทิตย์ตามปฏิทินไทย · unit อื่น = false |
| `before_tracking` | วันสุดท้ายของช่อง < `tracking_since` หรือ `tracking_since` เป็น null |
| `future` | วันแรกของช่อง > วันนี้ (ไทย) |
| `prev_at` | หน้าต่างก่อนหน้า (เดือนก่อน/ปีก่อน) · null เมื่อหน้าต่างก่อนหน้าทั้งหมดอยู่ก่อน `tracking_since` (หรือ tracking_since null) หรือ unit=year |
| `next_at` | หน้าต่างถัดไป · null เมื่อหน้าต่างนี้มีวันนี้อยู่แล้ว หรือ unit=year |
| `up` | `day` → `{unit:"month", at:"YYYY"}` · `month` → `{unit:"year", at:null}` · `year` → null |
| `summary.counted_days` | จำนวนวันในหน้าต่างที่ ≥ `tracking_since` และ ≤ วันนี้ |
| `summary.avg_per_day` | `total / counted_days` ปัดทศนิยม 2 ตำแหน่ง (เปลี่ยนจาก 1 ตำแหน่ง ผู้ใช้ตัดสิน 2026-12-13) · null เมื่อ `counted_days = 0` |
| `summary.max` | ช่องที่ `members + trials` มากสุด (เท่ากันเอาช่องแรก) · null เมื่อ `total = 0` |
| `summary.previous` | หน้าต่างก่อนหน้าแบบเดียวกัน `{at, total, avg_per_day}` (ใช้ `counted_days` ของหน้าต่างนั้น) · null เมื่อ unit=year หรือหน้าต่างก่อนหน้าอยู่ก่อน `tracking_since` ทั้งหมด |

validation → 400 `VALIDATION` ข้อความ `ช่วงเวลาไม่ถูกต้อง`: unit อื่น · `at` ผิดรูปแบบของ unit · ปี < 2020 · หน้าต่างอยู่หลังหน้าต่างปัจจุบัน (อนาคต)
errors: 400 `VALIDATION` · 401 · 403 `FORBIDDEN` / `TRIAL_NOT_ALLOWED`

### 4.3 GET /admin/dashboard/visits/export.csv?unit=&at= (ใหม่) · perm `dash.view`
- params และ validation เหมือน 4.2 · ไม่เขียน audit
- `Content-Type: text/csv; charset=utf-8` · `Content-Disposition: attachment; filename="visits-<unit>-<at|all>.csv"` (เช่น `visits-day-2026-12.csv`, `visits-year-all.csv`)
- body = UTF-8 BOM + ทุกบรรทัดจบ `\r\n` · ใช้ `csvLine` ของ `src/csv.js`
  1. `มุมมอง,<รายวันของเดือน YYYY-MM | รายเดือนของปี YYYY | รายปี>`
  2. `หมายเหตุ,รายเดือนและรายปีเป็นผลรวมของแต่ละวัน คนเดียวกันมาหลายวันนับหลายครั้ง` (มีเฉพาะ unit=month/year)
  3. บรรทัดว่าง
  4. `ช่วง,สมาชิก,guest,รวม` แล้วแถวละช่องตาม `buckets` (ข้ามช่อง `future`) · ช่อง `before_tracking` ใส่ค่าว่างทั้งสามคอลัมน์

### 4.4 GET /admin/dashboard/export.csv (แก้) · perm `dash.view`
ทุกอย่างเหมือนรอบ 1 · **เพิ่ม** ส่วนใหม่ต่อจากแถว KPI (หลังแถว `ล็อกอินล้มเหลว`) ก่อนส่วนรายวัน:
```
<บรรทัดว่าง>
ลำดับการใช้ซิม,คน,จำนวน
เตรียมโค้ดหุ่น (Build),6,10
เปิดซิม,18,95
บันทึกผล,15,80
หุ่นถึงเป้าครบ,11,52
```
(คอลัมน์ "จำนวน" = ครั้ง สำหรับ 2 ขั้นแรก และภารกิจ สำหรับ 2 ขั้นหลัง · ตัวเลขรวมทั้งเว็บ ไม่มีรายคน จึงยังใช้ `dash.view`)

### 4.5 GET /admin/sim-usage?range=&filter=&q=&page=&page_size= (ใหม่) · perm `data.view`
- `range` ∈ `7d, 30d, all` (ค่าเริ่มต้น `7d`) · `filter` ∈ `''`, `started_no_save`, `saved_no_goal` · `q` ค้นชื่อที่แสดง (ไม่สนตัวพิมพ์เล็กใหญ่, ≤ 80 ตัวอักษร) · `page_size` 10/20/30/50 (ค่าเริ่มต้น 20)
```json
{
  "range": "7d",
  "period": { "from": "2026-12-07", "to": "2026-12-13", "previous_from": "2026-11-30", "previous_to": "2026-12-06" },
  "steps": [
    { "key": "build", "people": 6, "count": 10 }, { "key": "start", "people": 18, "count": 95 },
    { "key": "save", "people": 15, "count": 80 }, { "key": "goal", "people": 11, "count": 52 }
  ],
  "items": [
    { "user_id": "u_8f2c", "display_name": "นก", "avatar_color": "#3b82f6", "builds": 2, "starts": 9, "saves": 0, "goals": 0, "last_at": "2026-12-13T04:20:00.000Z" }
  ],
  "total": 18, "page": 1, "page_size": 20
}
```
| ฟิลด์ | กฎ |
|---|---|
| `steps` | เหมือน `sim_usage.steps` ของ dashboard ช่วงเดียวกัน (ไม่ขึ้นกับ `filter`/`q`) · ใช้ฟังก์ชันเดียวกัน |
| `items[]` | หนึ่งแถวต่อผู้ใช้ที่มีอย่างน้อย 1 ขั้นในช่วงนี้ · เรียง `last_at` ใหม่ → เก่า แล้ว `user_id` |
| `display_name`, `avatar_color` | null เมื่อไม่พบผู้ใช้หรือ `status = 'deleted'` (หน้าเว็บแสดง "ผู้ใช้ที่ลบแล้ว") |
| `builds`, `starts` | จำนวนแถว audit `sim.build` / `sim.start` ของ `actor_id` นั้น |
| `saves`, `goals` | จำนวนภารกิจ (ไม่นับที่ลบ) / ที่ `result = 'ok'` ของ `user_id` นั้น |
| `last_at` | เวลาล่าสุดในทั้ง 4 ขั้น |
| `filter=started_no_save` | `starts > 0 AND saves = 0` ("เปิดซิมแล้วแต่ยังไม่บันทึก") |
| `filter=saved_no_goal` | `saves > 0 AND goals = 0` ("บันทึกแล้วแต่ยังไม่ถึงเป้าครบ") |
| `total` | หลังกรอง `filter` + `q` |
errors: 400 `VALIDATION` (range/filter/page_size ผิด) · 401 · 403 `FORBIDDEN` / `TRIAL_NOT_ALLOWED`

### 4.6 GET /admin/audit และ /admin/audit/export.csv (เพิ่ม) · perm `audit.view`
- param ใหม่ `group` ∈ `important, security, users, system` → `a.action IN (<รายการของกลุ่ม>)` · ใช้ร่วมกับ `actor, action, from, to, q` ได้ (AND) · ค่าอื่น → 400 `VALIDATION` ข้อความ `กลุ่มไม่ถูกต้อง`
- `items[]` เพิ่ม 2 ฟิลด์ (ฟิลด์เดิมครบ): `label` (ไทยจาก `ACTION_LABELS` · ไม่รู้จัก = `อื่น ๆ`) และ `group` (`security|users|system|null`)
- CSV: header เป็น `id,at,actor,action,label,target_type,target_id,summary,ip` (เพิ่ม `label` หลัง `action`) · ทุกบรรทัดจบ `\r\n` และใช้ `csvLine` ทุกช่องรวม header (แก้ให้ตรงกับ dashboard CSV)

## 5. ข้อมูลและกติกาการนับ
**ไม่มีตารางหรือคอลัมน์ใหม่ ไม่มี migration ไม่ต้องแก้ `schema.sql` หรือ `backend/migrations/postgres/`** · อ่านอย่างเดียวจาก `audit_log`, `missions`, `users`, `daily_visits`

### 5.1 ลำดับการใช้ซิม (`simUsage(db, bounds)`)
| ขั้น | คน (`people`) | จำนวน (`count`) |
|---|---|---|
| `build` เตรียมโค้ดหุ่น | `COUNT(DISTINCT actor_id)` ของ audit `sim.build` ที่ `actor_id IS NOT NULL` ในช่วง | จำนวนแถว (ครั้ง) |
| `start` เปิดซิม | เหมือนกันกับ `sim.start` | จำนวนแถว (ครั้ง) |
| `save` บันทึกผล | `COUNT(DISTINCT user_id)` ของ `missions` ที่ `deleted_at IS NULL` และ `started_at` ในช่วง | จำนวนภารกิจ |
| `goal` หุ่นถึงเป้าครบ | เหมือน `save` แต่ `result = 'ok'` | จำนวนภารกิจที่ถึงเป้าครบ |
- นับทุกบัญชีที่ล็อกอิน (สมาชิก ผู้ดูแล เจ้าของ) · guest ไม่ถูกนับเอง เพราะ guest เรียก `/sim/*` และบันทึกภารกิจไม่ได้ (ไม่มี `actor_id`/`user_id`)
- SQL ใช้ `GROUP BY actor_id, action` / `GROUP BY user_id` แล้วรวมใน JS · Postgres คืน `COUNT`/`SUM` เป็น string ต้องผ่าน `num()`
- `save` นับเท่า `kpi.missions.current.count` และ `goal` count เท่า `kpi.missions.current.ok` (ต้องตรงกัน มีเทส)
- **Build เป็นขั้นที่ข้ามได้** (สวิตช์ "Build ใหม่ก่อนรัน") คนเปิดซิมจึงมากกว่าคน Build ได้ · หน้าเว็บแสดง % ไปต่อเฉพาะ `save/start` และ `goal/save` (ปัดลง จำกัดไม่เกิน 100%)

### 5.2 กราฟคนเข้า (`visitsView(db, {unit, at, now})`)
อ่าน `dailyVisitsSince(db, <วันแรกของหน้าต่างก่อนหน้า>)` ครั้งเดียว แล้วรวมใน JS (ไม่ใช้ฟังก์ชันวันที่ของ DB เพื่อให้ SQLite/Postgres ได้ผลเท่ากัน) · ใช้ `thaiDay`, `addDays`, `trackingSince` เดิม

### 5.3 ชื่อการกระทำ กลุ่ม และการยุบแถว (`backend/src/admin/actions.js`)
`ACTION_LABELS` (ครบทุก action ที่มีใน `src/` และ `scripts/`):

| action | label | กลุ่ม |
|---|---|---|
| `auth.failed` | เข้าสู่ระบบไม่สำเร็จ | security |
| `auth.google_link` | ผูกบัญชี Google | security |
| `role.change` | เปลี่ยนบทบาท | security |
| `user.password` | เปลี่ยนรหัสผ่าน | security |
| `user.create_owner` | สร้างเจ้าของระบบ | security |
| `user.register` | สมัครสมาชิก | users |
| `user.suspend` | ระงับบัญชี | users |
| `user.ban` | แบนบัญชี | users |
| `user.unsuspend` | ยกเลิกการระงับ | users |
| `user.delete` | ลบบัญชี | users |
| `invite.create` | สร้างรหัสเชิญ | users |
| `settings.update` | ตั้งค่าเว็บ | system |
| `backup.run` | สำรองข้อมูล | system |
| `backup.test` | ทดสอบกู้ข้อมูล | system |
| `backup.restore` | กู้คืนข้อมูล | system |
| `lesson.trash` | ลบบทเรียน | system |
| `mission.delete` | ลบภารกิจ | system |
| `user.profile` | แก้โปรไฟล์ | – |
| `lesson.create` / `lesson.update` / `lesson.publish` / `lesson.restore` | สร้างบทเรียน / แก้บทเรียน / เผยแพร่บทเรียน / กู้บทเรียนคืน | – |
| `announce.create` / `announce.update` / `announce.delete` | สร้างประกาศ / แก้ประกาศ / ลบประกาศ | – |
| `message.update` / `message.delete` | อัปเดตข้อความติดต่อ / ลบข้อความติดต่อ | – |
| `mission.save` | บันทึกภารกิจ | – |
| `sim.build` / `sim.start` / `sim.stop` / `sim.reset` | เตรียมโค้ดหุ่น (Build) / เปิดซิม / ปิดซิม / รีเซ็ตซิม | – |
- `ACTION_GROUPS = { security: [...], users: [...], system: [...] }` · `important` = รวม 3 กลุ่ม (17 action = `IMPORTANT_ACTIONS` เดิม 15 + `auth.failed` + `user.create_owner`)
- `IMPORTANT_ACTIONS` ใน `dashboard.js` ถูกแทนด้วยของใน `actions.js` (export ชื่อเดิมไว้ได้ถ้าเทสเดิมใช้ แต่ค่าต้องมาจาก `actions.js`)

**การยุบแถวล็อกอินล้มเหลว** (ต่อแท็บ): ดึง ≤ 200 แถวล่าสุดของกลุ่มในช่วง (`ORDER BY id DESC`) แล้วเดินจากใหม่ → เก่า
- แถว `auth.failed` ต่อกับกลุ่มยุบก่อนหน้าได้ เมื่อแถวก่อนหน้าในรายการ (ที่ติดกัน) เป็น `auth.failed` และ **บัญชีเดียวกัน หรือ IP เดียวกัน** กับแถวแรกของกลุ่ม
- บัญชี = ข้อความในวงเล็บท้าย `summary` (`เข้าสู่ระบบไม่สำเร็จ (<email>)` ที่ `auth/routes.js` เขียน) · แยกด้วยฟังก์ชันเดียว `failedAccount(summary)` · หาไม่ได้ = null (ไม่ต่อด้วยบัญชี)
- IP ใช้เทียบใน server เท่านั้น **ห้ามส่งออกไปใน response ทั้งตรงและแบบ hash**
- บัญชีแสดงแบบปิดบัง `maskAccount`: ตรงรูปแบบอีเมลจริง (`^[^@\s]+@[^@\s]+\.[a-z]{2,}$`) → 2 ตัวแรกของส่วนหน้า + `•••@` + โดเมน (`so•••@gmail.com`) · มี `@` แต่ไม่ใช่อีเมลจริง (เช่นรหัสผ่าน `Tiger@2024secret`) → 2 ตัวแรก + `•••` ห้ามแสดงส่วนหลัง `@` (QA รอบ 2) · ไม่มี `@` → 2 ตัวแรก + `•••` · ว่าง/null → ไม่แสดงส่วนบัญชี
- `summary` ของแถวยุบ: 1 บัญชี → `เข้าสู่ระบบไม่สำเร็จ <n> ครั้ง · บัญชี <masked>` · หลายบัญชี → `เข้าสู่ระบบไม่สำเร็จ <n> ครั้ง · <k> บัญชีจากที่เดียวกัน` · `n = 1` ไม่ต้องมี `<n> ครั้ง` (`เข้าสู่ระบบไม่สำเร็จ · บัญชี <masked>`)
- ถ้า 200 แถวยุบแล้วเหลือไม่ถึง 8 ก็แสดงเท่าที่มี (ลิงก์ดูทั้งหมดยังพาไปครบ)

### 5.4 ใครเขียน / ใครอ่าน
| ข้อมูล | เขียน (เดิม ไม่เปลี่ยน) | อ่าน (รอบนี้) |
|---|---|---|
| `audit_log` `sim.build`, `sim.start` | `sim/routes.js` | `simUsage` |
| `audit_log` กลุ่มสำคัญ | routes ต่าง ๆ, `scripts/create-owner.js` | `dashboard.activity`, `listAudit` (group) |
| `missions` | `missions/` | `simUsage`, `kpiFor` |
| `daily_visits` | `bumpDailyVisit` | `visitsView`, `visitsCsv` |

## 6. หน้าจอและข้อความ (ข้อความไทยทุกจุด)

### 6.1 หน้า Dashboard (`/admin`) เรียงบนลงล่าง
1. หัวหน้า: `Dashboard` · คำอธิบาย `ภาพรวมของเว็บ: ระบบทำงานปกติไหม มีอะไรต้องจัดการ และมีคนใช้มากแค่ไหน` · ปุ่มช่วงเวลา `7 วัน | 30 วัน | ทั้งหมด` (aria-label `ช่วงเวลาของหน้านี้`) · ปุ่ม `ส่งออก CSV` (เดิม)
   - **ปุ่มช่วงเวลา (ผู้ใช้ตัดสิน 2026-12-13):** ปุ่มเดียวคุมทั้งหน้า · ป้ายหน้าปุ่ม `ดูข้อมูลย้อนหลัง:` · ทุกการ์ดมีบรรทัดเล็กใต้หัวข้อบอกช่วงของตัวเอง: KPI, ลำดับการใช้ซิม, กิจกรรมสำคัญ = `ใน 7 วันที่ผ่านมา` / `ใน 30 วันที่ผ่านมา` / `ทั้งหมดตั้งแต่เริ่มเก็บข้อมูล` (เปลี่ยนตามปุ่ม) · แถบสุขภาพระบบ และต้องจัดการ = `ตอนนี้` · กราฟคนเข้า = `เลือกช่วงได้ในกราฟ` (ไม่ขึ้นกับปุ่มด้านบน)
2. แถบสุขภาพระบบ (เดิม)
3. **ต้องจัดการ** · คำอธิบาย `เรื่องที่ควรดูวันนี้ กดเพื่อไปจัดการ` · ไม่มีรายการ: `ไม่มีเรื่องค้าง` (เดิม)
4. KPI 4 ช่อง (ข้อความเดิม) + ลิงก์ใต้ตัวเลข:
   - `สมาชิกใหม่` → `ดูรายชื่อ` ไป `/admin/users` (หน้านี้เรียงสมัครล่าสุดก่อนอยู่แล้ว ตาม `listUsers ORDER BY created_at DESC` ไม่ต้องเพิ่ม `sort`) · แสดงเมื่อ `can('users.view')`
   - `ภารกิจ` → `ดูภารกิจ` ไป `/admin/missions` · แสดงเมื่อ `can('data.view')`
   - คนเข้า / guest ที่สมัคร: ไม่มีลิงก์ (รายละเอียดอยู่ในกราฟด้านล่าง)
5. **คนเข้าใช้เว็บ** (การ์ดกราฟ ข้อ 6.2)
6. แถว 2 คอลัมน์ (≤ 900px เรียงซ้อน): **ลำดับการใช้ซิม** (ข้อ 6.3) | **กิจกรรมสำคัญ** (ข้อ 6.4)

### 6.2 การ์ด "คนเข้าใช้เว็บ" (`features/admin/VisitsPanel.jsx` + `VisitsChart.jsx`)
- หัวข้อ `คนเข้าใช้เว็บ` · คำอธิบายตาม unit:
  - day: `จำนวนคนที่เข้าเว็บในแต่ละวัน (คนเดียวกันในวันเดียวนับครั้งเดียว)`
  - month: `ผลรวมคนเข้าของทุกวันในแต่ละเดือน (คนเดียวกันมาหลายวันนับหลายครั้ง)`
  - year: `ผลรวมคนเข้าของทุกวันในแต่ละปี (คนเดียวกันมาหลายวันนับหลายครั้ง)`
- แถบควบคุม (ห่อบรรทัดได้ที่ 360px):
  - `Segmented` aria-label `ดูเป็น` ตัวเลือก `วัน | เดือน | ปี` (สลับ unit แล้ว `at` = ช่วงปัจจุบันของ unit ใหม่)
  - ปุ่ม ◀ aria-label `ช่วงก่อนหน้า` (disabled เมื่อ `prev_at` null) · ชื่อหน้าต่างตรงกลาง · ปุ่ม ▶ aria-label `ช่วงถัดไป` (disabled เมื่อ `next_at` null)
  - ชื่อหน้าต่าง: day `ธันวาคม 2569` · month `ปี 2569` · year `ทุกปี` (ปี พ.ศ. จาก `toLocaleDateString('th-TH', {timeZone:'Asia/Bangkok'})`)
  - ปุ่ม `ขึ้นไปดูรายเดือน` (เมื่อ unit=day) / `ขึ้นไปดูรายปี` (เมื่อ unit=month) ใช้ `up`
  - ปุ่ม `วันนี้` → กลับมุมมองเริ่มต้น (day + เดือนปัจจุบัน) · ซ่อนเมื่ออยู่มุมมองเริ่มต้นแล้ว
  - ลิงก์ `ส่งออก CSV` → `/api/v1/admin/dashboard/visits/export.csv?unit=<unit>&at=<at>` (มุมมองที่เลือก)
- กราฟ: แท่งซ้อน สมาชิก (ล่าง `--blue`) + guest (บน `--orange`) · แต่ละแท่งเป็น `<button type="button">`
  - aria-label: `<ชื่อช่อง>: สมาชิก <m> คน, guest <t> คน, รวม <m+t> คน` · ช่องก่อนเริ่มนับ: `<ชื่อช่อง>: ยังไม่เริ่มนับ` · ช่องอนาคต: ไม่เป็นปุ่ม (div ว่าง)
  - ชื่อช่อง: day `6 ธ.ค. 2569` · month `ธันวาคม 2569` · year `ปี 2569`
  - วันเสาร์/อาทิตย์: แท่งจางลง (opacity 0.55) · ใต้กราฟมีคำอธิบายสั้น `แท่งจาง = เสาร์-อาทิตย์` (แสดงเฉพาะ unit=day)
  - ช่วงก่อน `tracking_since`: พื้นหลังแถบจาง (`--line-2`) คลุมช่องเหล่านั้น + ป้ายบนแถบ `เริ่มนับ <วันที่ไทยแบบสั้น เช่น 5 ธ.ค. 2569>` (ถ้าแถบแคบกว่าป้ายให้วางป้ายเหนือกราฟชิดซ้าย)
  - **ดูค่า**: hover หรือ focus หรือแตะ → แสดงในบรรทัดรายละเอียดใต้กราฟ (บรรทัดคงที่ ไม่ใช้ tooltip ลอย กันล้นที่ 360px) ข้อความ `<ชื่อช่อง> · สมาชิก <m> · guest <t> · รวม <m+t> คน` · ไม่มีแท่งที่เลือก: `ชี้หรือแตะแท่งเพื่อดูตัวเลข`
  - **เจาะลง** (unit=year/month เท่านั้น): เมาส์คลิก หรือ Enter/Space บนแท่ง → ไปมุมมองย่อย · ทัชสกรีน: แตะครั้งแรก = เลือก (แสดงค่า) แตะแท่งเดิมซ้ำ = เจาะลง · บรรทัดรายละเอียดของแท่งที่เจาะได้มีปุ่ม `ดูรายวันของเดือนนี้` / `ดูรายเดือนของปีนี้` ด้วย
  - คีย์บอร์ด: ลูกศรซ้าย/ขวาย้าย focus ระหว่างแท่ง (roving tabindex: tab เข้ากราฟได้จุดเดียว)
- บรรทัดสรุป (ใต้กราฟ): `เฉลี่ย <avg> คน/วัน · สูงสุด <max.total> คน (<ชื่อช่อง max>) · <delta>`
  - `<delta>` = `fmtDelta(avg_per_day, previous.avg_per_day, 'เดือนก่อน' | 'ปีก่อน')` → เช่น `▲ 15% จากเดือนก่อน` (เทียบค่าเฉลี่ยต่อวัน เพื่อให้เดือนที่ยังไม่จบเทียบได้ยุติธรรม) · ไม่มี previous → ไม่แสดงส่วนนี้
  - `avg_per_day` null → `ยังไม่มีข้อมูลในช่วงนี้`
- legend: `● สมาชิก` `● guest`
- สถานะ: loading = Skeleton สูง 180 · error = `ErrorNotice` + ลองใหม่ (การ์ดอื่นยังใช้ได้) · `tracking_since` null = `ยังไม่มีข้อมูลคนเข้า ระบบเริ่มนับหลังอัปเดตนี้` · ช่วงนี้ total 0 แต่เริ่มนับแล้ว = กราฟว่างพร้อมบรรทัด `ยังไม่มีคนเข้าในช่วงนี้`
- สถานะ unit/at เก็บใน state ของการ์ด (ไม่ใส่ URL ของหน้า Dashboard · ไม่ผูกกับ `range`)

### 6.3 การ์ด "ลำดับการใช้ซิม" (`features/admin/SimUsageSteps.jsx` ใช้ทั้ง dashboard และหน้า sim-usage)
- หัวข้อ `ลำดับการใช้ซิม` · คำอธิบาย `มีกี่คนที่ไปถึงแต่ละขั้น ตั้งแต่เตรียมหุ่นจนหุ่นไปถึงเป้าหมาย (ช่วงเวลาตามที่เลือกด้านบน)`
- 4 ช่อง (≥ 640px เรียงแนวนอน 4 คอลัมน์ · < 640px 2×2) แต่ละช่อง:
  | key | ชื่อขั้น | คำอธิบายใต้ชื่อ | ตัวเล็กใต้ตัวเลข |
  |---|---|---|---|
  | build | `เตรียมโค้ดหุ่น` | `กด Build ก่อนเปิดซิม (ข้ามได้ถ้าไม่ได้แก้โค้ด)` | `<count> ครั้ง` |
  | start | `เปิดซิม` | `เปิดสนามจำลองให้หุ่นวิ่ง` | `<count> ครั้ง` |
  | save | `บันทึกผล` | `บันทึกภารกิจขึ้นเว็บ` | `<count> ภารกิจ` |
  | goal | `หุ่นถึงเป้าครบ` | `ภารกิจที่หุ่นไปถึงทุกเป้าหมาย` | `<count> ภารกิจ` |
  - ตัวเลขใหญ่ = `<people> คน`
  - บรรทัด % (เฉพาะ save, goal): `<p>% ของคนที่<เปิดซิม|บันทึกผล>` · ตัวหารเป็น 0 → `–`
- ลิงก์ `ดูทั้งหมด` (มุมขวาบน) → `/admin/sim-usage?range=<range>` · แสดงเมื่อ `can('data.view')`
- ทุกขั้นเป็น 0 → ช่องยังแสดงเลข 0 + บรรทัด `ยังไม่มีใครใช้ซิมในช่วงนี้`

### 6.4 การ์ด "กิจกรรมสำคัญ" (`features/admin/ActivityCard.jsx`)
- หัวข้อ `กิจกรรมสำคัญ` · คำอธิบาย `เรื่องที่ผู้ดูแลควรรู้ในช่วงเวลาที่เลือก`
- บรรทัดสรุปความปลอดภัย (อยู่ใต้คำอธิบาย ทุกแท็บ): `ล็อกอินล้มเหลว <current> ครั้งในช่วงนี้` + ` · <fmtDelta(current, previous)>` (ถ้ามี) · ถ้า `last_24h ≥ threshold_24h` ใส่ Pill `warn` `เกินเกณฑ์ใน 24 ชม.`
- แท็บ (role="tablist", ลูกศรซ้าย/ขวาสลับได้): `ทั้งหมด` | `ความปลอดภัย` | `ผู้ใช้` | `ระบบ` · ค่าเริ่มต้น `ทั้งหมด` · ที่ 360px แท็บเลื่อนแนวนอนได้
- แถว (≤ 8): บรรทัดบน = `summary` ตัดเหลือบรรทัดเดียว (`text-overflow: ellipsis`, ข้อความเต็มใน `title`) · บรรทัดล่าง (เล็ก จาง) = `<actor_name ?? 'ระบบ'> · <fmtRelative(at)>` · ขวา = Pill `label` (tone `warn` เมื่อ `failed`, นอกนั้น `gray`) · แถวยุบที่ `count > 1` แสดงช่วงเวลา `<fmtRelative(first_at)> ถึง <fmtRelative(at)>` แทนเวลาเดียว
- ท้ายการ์ด: ลิงก์ `ดูทั้งหมด (<total ใส่ตัวคั่นหลักพัน>)` → `activity.<tab>.link` · แสดงเมื่อ `can('audit.view')` และ `total > 0`
- ว่าง: ทั้งหมด `ยังไม่มีกิจกรรมสำคัญในช่วงนี้` · ความปลอดภัย `ไม่มีเรื่องความปลอดภัยในช่วงนี้` · ผู้ใช้ `ไม่มีความเคลื่อนไหวของผู้ใช้ในช่วงนี้` · ระบบ `ไม่มีการเปลี่ยนแปลงระบบในช่วงนี้`
- **ไม่มี IP ในการ์ดนี้เลย** (response ไม่มี IP อยู่แล้ว)

### 6.5 หน้าใหม่ "การใช้ซิมรายคน" (`/admin/sim-usage`, `pages/admin/SimUsage.jsx`)
- guard `RequirePerm perm="data.view"` · เมนูข้าง: **เพิ่ม** (ผู้ใช้ตัดสิน 2026-12-13) ใน `layouts/AdminLayout.jsx` กลุ่ม "ผู้ใช้และข้อมูล" ต่อจาก "ภารกิจและข้อมูล": `['/admin/sim-usage', <ไอคอนที่มีอยู่แล้ว>, 'การใช้ซิมรายคน', 'data.view']` และยังเข้าจากการ์ดบน Dashboard ได้ · ปุ่มกลับ `← กลับไปภาพรวม` ไป `/admin`
- หัวหน้า `การใช้ซิมรายคน` · คำอธิบาย `ดูว่าแต่ละคนไปถึงขั้นไหน เพื่อช่วยคนที่ติดอยู่` · ช่วงเวลา `7 วัน | 30 วัน | ทั้งหมด`
- บน: `SimUsageSteps` (ไม่มีลิงก์ดูทั้งหมด)
- แถบตัวกรอง: ค้นหา placeholder `ค้นหาชื่อ` · Select aria-label `แสดงเฉพาะ` ตัวเลือก `ทุกคน` / `เปิดซิมแล้วแต่ยังไม่บันทึก` / `บันทึกแล้วแต่ยังไม่ถึงเป้าครบ`
- ตาราง (`tscroll` เลื่อนแนวนอนที่ 360px) หัวคอลัมน์: `ชื่อ` · `เตรียมโค้ด (ครั้ง)` · `เปิดซิม (ครั้ง)` · `บันทึก (ภารกิจ)` · `ถึงเป้า (ภารกิจ)` · `ล่าสุด`
  - ชื่อ null → `ผู้ใช้ที่ลบแล้ว` (จาง) · ชื่อมีลิงก์ `ดูภารกิจ` ไป `/admin/missions?user=<user_id>` (เฉพาะชื่อที่ไม่ null · `MissionListPage` ส่ง param จาก URL ต่อให้ API อยู่แล้ว · การแสดงชิป "กรองตามคน" ในหน้านั้นไม่ทำรอบนี้)
  - ตัวเลข 0 แสดง `0` สีจาง · `ล่าสุด` = `fmtRelative(last_at)` + `title` = `fmtDateTime`
- `Pager` มาตรฐาน · ตัวกรองทั้งหมด (`range, filter, q, page, page_size`) อยู่ใน URL ผ่าน `useListParams`
- สถานะ: loading = Skeleton 4 แถว · ว่าง (ไม่มีตัวกรอง) `EmptyState` title `ยังไม่มีใครใช้ซิมในช่วงนี้` · ว่าง (มีตัวกรอง) title `ไม่พบรายชื่อที่ตรงกับตัวกรอง` + `ลองเปลี่ยนตัวกรองหรือช่วงเวลา` · error = `ErrorNotice` · ไม่มีสิทธิ์ = หน้า 403 ของ guard เดิม

### 6.6 หน้า Audit (`pages/admin/Audit.jsx`)
- อ่านตัวกรองจาก URL: `q, action, group, from, page, page_size` (เดิมอ่าน `q, action` อยู่แล้วผ่าน `useListParams` · เพิ่ม `group`, `from`)
- คอลัมน์ "การกระทำ" แสดง `label` (ไม่แสดง `action` ดิบ) · Pill tone `warn` เมื่อ `action === 'auth.failed'` (เดิม)
- Select ใหม่ aria-label `กลุ่ม`: `ทุกกลุ่ม` / `กิจกรรมสำคัญ` / `ความปลอดภัย` / `ผู้ใช้` / `ระบบ`
- Select เดิม aria-label `กรองการกระทำ` เพิ่มตัวเลือก `auth.failed` = `เข้าสู่ระบบไม่สำเร็จ` (ต่อจาก `เข้าสู่ระบบ`)
- มี `from` ใน URL → ชิปข้างตัวกรอง `ตั้งแต่ <fmtDay สั้น>` + ปุ่มปิด aria-label `ล้างช่วงเวลา` (ลบ `from` จาก URL)
- ปุ่ม `ส่งออก CSV` ส่ง `q, action, group, from` ด้วย
- แถวกางยังแสดง IP เหมือนเดิม (หน้านี้ต้อง `audit.view` · หลัก "ไม่โชว์ IP" ใช้กับ Dashboard)

## 7. ความปลอดภัย
- สิทธิ์ตรวจที่ server ทุก endpoint: dashboard/visits/visits CSV = `dash.view` · sim-usage = `data.view` · audit = `audit.view` · UI ซ่อนลิงก์ด้วย `can()` เป็นแค่ความสะดวก
- input: `unit`, `range`, `filter`, `group` เป็น whitelist · `at` ตรวจด้วย regex + ช่วงปี · `q` ตัดที่ 80 ตัวอักษร ใช้ parameter binding (`LIKE ?` หรือกรองใน JS) · `page_size` ผ่าน `readPage`
- รายการ `IN (...)` ของ group สร้างจากค่าคงที่ใน `actions.js` เท่านั้น (placeholder `?`) ห้ามต่อ string จากผู้ใช้
- IP ไม่ออกจาก server ใน `/admin/dashboard` · บัญชีที่พิมพ์ผิดถูกปิดบัง (`maskAccount`) เผื่อมีคนพิมพ์รหัสผ่านลงช่องอีเมล
- CSV ทุกไฟล์ผ่าน `csvLine` (กัน CSV injection) · ไม่เขียน audit เพราะอ่านอย่างเดียว
- rate limit: ใช้ของหลังบ้านเดิม (ไม่เพิ่ม)
- ความปลอดภัยของหุ่น: ไม่แตะ ROS, `/sim/*`, launch, service หรือ shell
- ไม่แตะ auth/session/migration/ความลับ → **QA ใช้ sonnet ได้**

## 8. โครงไฟล์
| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `backend/src/admin/actions.js` (ใหม่) | service (ค่าคงที่ + ฟังก์ชันบริสุทธิ์) | `ACTION_LABELS`, `ACTION_GROUPS`, `GROUP_KEYS`, `actionsOf(group)`, `labelOf`, `groupOf`, `failedAccount`, `maskAccount`, `collapseFailed(rows)` |
| `backend/src/admin/dashboard.js` | service | `simUsage`, `activityFor`, shape ใหม่ 4.1, CSV 4.4, ตัด `per_day/funnel/security/recent` |
| `backend/src/admin/visits.js` (ใหม่) | service | `visitsView`, `visitsCsv`, `parseVisitsQuery` |
| `backend/src/admin/simUsage.js` (ใหม่) | service | `simUsagePeople(db, {range, filter, q}, pager)` ใช้ `simUsage` จาก dashboard |
| `backend/src/admin/routes.js` | route | 3 route ใหม่ + `group` ใน `auditFilter` + `label/group` ใน items |
| `backend/src/db/audit.js` | repo | `where()` รับ `actions` (array → `IN`) · CSV header + `label` + `\r\n` |
| `frontend/src/features/admin/VisitsPanel.jsx` (ใหม่) | features | ดึง 4.2 + แถบควบคุม + สรุป |
| `frontend/src/features/admin/VisitsChart.jsx` | features | เขียนใหม่: แท่งปุ่ม, weekend, แถบก่อนเริ่มนับ, เลือก/เจาะลง |
| `frontend/src/features/admin/SimUsageSteps.jsx` (ใหม่) | features | 4 ขั้น ใช้ 2 หน้า |
| `frontend/src/features/admin/ActivityCard.jsx` (ใหม่) | features | แท็บ + แถว + ลิงก์ |
| `frontend/src/features/admin/labels.js` (ใหม่) | features | ข้อความของขั้น (ข้อ 6.3), ชื่อช่องกราฟ (`bucketLabel`, `windowLabel`) |
| `frontend/src/pages/admin/Dashboard.jsx` | pages | ประกอบการ์ดใหม่ ตัด Funnel/ความปลอดภัย/กิจกรรมล่าสุดเดิม |
| `frontend/src/pages/admin/SimUsage.jsx` (ใหม่) | pages | หน้า 6.5 |
| `frontend/src/pages/admin/Audit.jsx` | pages | 6.6 |
| `frontend/src/main.jsx` | (root) | route `admin/sim-usage` ใต้ `RequirePerm perm="data.view"` |
| `frontend/src/lib/format.js` | lib | `fmtDelta(current, previous, than = 'ช่วงก่อน')` → `… จาก<than>` (ค่าเดิมไม่เปลี่ยน) |
| `frontend/src/styles/components.css` | styles | `.chart` ปุ่มแท่ง, `.vbar.wkd`, `.chart-band`, `.chart-detail`, `.one-line` · แท็บใช้ `.tabs` เดิมใน `layouts.css` (เพิ่ม `overflow-x: auto` ได้) |

## 9. ผลกระทบต่อของเดิม
- `funnel` ถูกแทนด้วย `sim_usage` (หน่วยเปลี่ยนจาก "ครั้ง" เป็น "คน + ครั้ง/ภารกิจ"): ผู้ใช้ฟิลด์เดิมคือ `Dashboard.jsx` (component `Funnel`), `Dashboard.test.jsx`, `backend/test/dashboard.test.js`, `backend/test/admin.test.js` (ถ้าตรวจ key), `frontend/e2e/qa-owner-dashboard.spec.js` (mock) · ไม่มีผู้ใช้อื่น (grep แล้ว)
- CSV dashboard: **ไม่มี** `funnel` มาก่อน รอบนี้เพิ่มส่วน "ลำดับการใช้ซิม" (4.4) · ส่วนเดิมไม่เปลี่ยนลำดับ
- `per_day`, `security`, `recent` ถูกตัด: ผู้ใช้คือไฟล์ชุดเดียวกันข้างบน
- `/admin/audit` เพิ่มฟิลด์อย่างเดียว (ไม่ทำลายของเดิม) · CSV audit header เพิ่มคอลัมน์ `label` และเปลี่ยนท้ายบรรทัดเป็น `\r\n`
- `/admin/activity` (API ประวัติการใช้งานเดิม) ไม่แก้

## 10. เกณฑ์ว่าเสร็จ (qa-reviewer)
**backend** (`node --test`)
1. `/admin/dashboard`: ไม่มี `per_day, funnel, security, recent` · มี `sim_usage.steps` 4 ขั้นเรียงถูก · `failed_logins` ค่าเดิม · `todo[failed_logins].link === '/admin/audit?action=auth.failed'`
2. `sim_usage`: คนเดียวกัน build 3 ครั้ง = people 1 count 3 · actor null ไม่นับ · ภารกิจที่ลบไม่นับ · `save.count === kpi.missions.current.count` และ `goal.count === kpi.missions.current.ok` · นอกช่วงไม่นับ
3. `activity`: ครบ 4 แท็บ · ≤ 8 แถว · ไม่มี key `ip`/`action` ใน response (ตรวจด้วย `JSON.stringify` ไม่พบ IP ที่ seed) · 5 แถว `auth.failed` บัญชีเดียวกันติดกัน → 1 แถว `count 5` · คนละบัญชี IP เดียวกัน → ยุบ + `2 บัญชีจากที่เดียวกัน` · มีแถวอื่นคั่น → ไม่ยุบข้าม · `total` = จำนวนดิบ · `link` มี `from` (ไม่มีเมื่อ all) · role.change summary เป็นไทยตามรูปแบบ
4. `maskAccount`: `somchai@gmail.com` → `so•••@gmail.com` · `ab` → `ab•••` · `Tiger@2024secret` → `Ti•••` · null → null
5. `/admin/dashboard/visits`: ค่าเริ่มต้น = day + เดือนปัจจุบัน · ธันวาคมมี 31 ช่อง · weekend ถูกวัน (เช่น 2026-12-05 เสาร์, 2026-12-06 อาทิตย์) · `before_tracking`/`future` ถูก · month รวมรายวันถูก · `prev_at`/`next_at`/`up` ตามตาราง · `avg_per_day` ใช้ `counted_days` · `at` ผิดรูปแบบ/อนาคต/unit แปลก → 400 · member → 403 · guest → 403 `TRIAL_NOT_ALLOWED`
6. visits CSV: BOM, `\r\n` ทุกบรรทัด, หมายเหตุรายเดือน, ข้าม future, ช่องก่อนเริ่มนับเป็นค่าว่าง, filename
7. dashboard CSV: มีส่วน "ลำดับการใช้ซิม" 4 แถวตามข้อความ 4.4 ในตำแหน่งที่กำหนด
8. `/admin/sim-usage`: ต้อง `data.view` (member 403) · filter สองแบบกรองถูก · `q` ค้นชื่อ · pagination `{items,total,page,page_size}` · page_size 15 → 400 · ผู้ใช้ status deleted → `display_name` null
9. `/admin/audit?group=security` คืนเฉพาะ action ในกลุ่ม · group แปลก → 400 · items มี `label` และ `group` · CSV header ใหม่
10. ทุก action string ที่เขียนใน `backend/src/**` และ `backend/scripts/**` มีใน `ACTION_LABELS` (เทสอ่านไฟล์ด้วย regex `action: '([a-z_.]+)'` + `'user.suspend'`, `'user.ban'`, `'lesson.publish'`, `'lesson.update'`)
11. ชุดเต็ม `cd backend && npm test` ผ่าน

**frontend** (`npm run check` + `npm run test:e2e`)
12. `Dashboard.test.jsx`: การ์ด 3 ใบใหม่แสดงข้อความตามข้อ 6 · ไม่มีข้อความรหัสดิบ (`auth.failed`, `sim.`, `role.`) ใน DOM · ลิงก์ `ดูทั้งหมด` ของ sim usage ซ่อนเมื่อไม่มี `data.view`
13. `VisitsChart`/`VisitsPanel` test: สลับ วัน/เดือน/ปี เรียก URL ถูก · ◀ ▶ disabled ตาม `prev_at/next_at` · คลิกแท่งเดือน → เรียก `unit=day&at=YYYY-MM` · Enter บนแท่งเจาะลงได้ · ลูกศรย้าย focus · focus แสดงบรรทัดรายละเอียด · ปุ่ม `วันนี้` · แถบ `เริ่มนับ` · ไม่มี tracking → ข้อความว่าง
14. `ActivityCard` test: สลับแท็บด้วยคลิกและลูกศร · ลิงก์ `ดูทั้งหมด (N)` ตรงแท็บ · ข้อความว่างแต่ละแท็บ · แถวยุบแสดงช่วงเวลา
15. `SimUsage` test: ตัวกรองอยู่ใน URL · EmptyState สองแบบ · ผู้ใช้ที่ลบแล้ว
16. `Audit` test: เปิดด้วย `?action=auth.failed&group=security&from=...` แล้ว request มีทั้งสาม · แสดง `label` ไม่แสดง action ดิบ · ชิป `ตั้งแต่` ลบได้
17. e2e `qa-owner-dashboard.spec.js` (mock ใหม่) desktop + 360px: ไม่มี scroll แนวนอนของหน้า (ยกเว้นใน `.tscroll`/แท็บ) · แตะแท่งแสดงค่า แตะซ้ำเจาะลง · กด `ดูทั้งหมด` ของ sim usage ไป `/admin/sim-usage` · ใช้ Tab + Enter ผ่านกราฟได้
18. lint ไม่มี warning เพิ่ม (ไฟล์ที่แตะต้องแก้ warning ในไฟล์นั้นด้วย) · สีทุกค่าเป็น token
