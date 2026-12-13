# Data model (ฝั่งเซิร์ฟเวอร์เว็บ)

ข้อมูลที่อยู่บนเครื่องผู้ใช้ (โค้ดหุ่น, worlds, token ตัวเชื่อม) **ไม่อยู่ในฐานข้อมูลนี้**
เวลาเก็บเป็น `timestamptz` (ISO 8601) แสดงผลเป็นเวลาไทย

## users
| ฟิลด์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid | |
| email | citext unique | |
| display_name | text ≤40 | |
| password_hash | text? | `scrypt$salt$key` (`auth/passwords.js`) · **null = บัญชีที่สมัครผ่าน Google** ล็อกอินด้วยรหัสผ่านไม่ได้ (migration 004) |
| google_sub | text? unique | `sub` จาก id_token ของ Google · null = ยังไม่ผูก · ผูกแล้วห้ามเขียนทับ · ห้ามส่งออกทาง API (migration 004) |
| role | enum `member`, `admin` | ผู้เยี่ยมชมและผู้ทดลองใช้ (guest, บทบาท `trial`) ไม่มีแถว |
| is_owner | bool | ต้อง role=admin · ต้องมี owner ≥1 เสมอ |
| status | enum `unverified`, `active`, `suspended`, `banned`, `deleted` | |
| email_verified_at | text? (ISO 8601) | null = ยังไม่ยืนยัน · ตั้งเมื่อสมัครด้วยรหัสอีเมล, สมัครด้วย Google หรือผูก Google เข้าบัญชีเก่า (migration 005) |
| needs_display_name | int 0/1 default 0 | 1 = บัญชีใหม่ที่ยังไม่ได้ตั้งชื่อที่แสดง (migration 005) |
| tour_done_at | text? (ISO 8601) | null = ยังไม่เคยจบ/ข้ามทัวร์คอนโซล · เขียนโดย `POST /me/tour/done` ครั้งแรกเท่านั้น (migration 007) |
| totp_secret | text? (เข้ารหัส) | บังคับเมื่อ role=admin |
| avatar_color | text | |
| locale | text default `th` | |
| created_at, last_seen_at, deleted_at | timestamptz | deleted_at + 30 วัน = ลบจริง |

## suspensions
| ฟิลด์ | ชนิด |
|---|---|
| id, user_id | uuid |
| kind | enum `suspend`, `ban` |
| reason_code | text (dropdown) |
| message_to_user | text |
| internal_note | text |
| until | timestamptz? (null = ถาวร) |
| created_by, created_at | |
| lifted_by, lifted_at, lift_reason | ? |

## sessions
id · user_id · created_at · last_seen_at · ip · user_agent · remember (bool) · revoked_at
ใช้แสดง “อุปกรณ์ที่เข้าสู่ระบบ” และบังคับออก

## paired_machines
| ฟิลด์ | หมายเหตุ |
|---|---|
| id, user_id | |
| name | “คอมที่บ้าน” |
| agent_version, os_info | รายงานจากตัวเชื่อมตอนจับคู่/เชื่อม |
| first_paired_at, last_used_at, revoked_at | |

> token จริงอยู่ในเบราว์เซอร์และตัวเชื่อม เซิร์ฟเวอร์เก็บแค่รายการเครื่องไว้แสดงในโปรไฟล์และนับเวอร์ชันในหลังบ้าน

## user_robot_prefs
user_id · robot_ns (`/mbot1`) · display_name · color — ชื่อและสีหุ่นที่ผู้ใช้ตั้ง (ผู้เยี่ยมชมเก็บใน localStorage)

## missions
| ฟิลด์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | serial | แสดงเป็น #id |
| user_id | uuid | |
| source | enum `sim`, `real` | |
| world | text | ชื่อโลก หรือชื่อสนามจริง |
| robot_count | int | |
| result | enum `ok`, `part`, `stop` | ครบ / บางตัว / หยุดฉุกเฉิน |
| started_at, ended_at | timestamptz | |
| duration_s | int | วินาที · ภารกิจที่บันทึกตั้งแต่ 2026-12-13 และหุ่นถึงครบ = จนตัวสุดท้ายถึงเป้าหมาย ไม่งั้น = จนกดจบ (ดูด้านล่าง) |
| junction_count, dead_end_count | int | |
| map_name | text? | ตั้งชื่อแล้ว = ใช้เป็นแผนที่อ้างอิง/ตัดทางรอบหน้าได้ |
| env | jsonb (เก็บจริงเป็น TEXT JSON ทั้ง SQLite และ Postgres) | `{ code_commit, code_branch, headless, end_reason, sim_session, attempt, agent_version?, machine_name?, params? }` · ดู "missions.env" ด้านล่าง |
| files | jsonb | key ของไฟล์ใน storage: `log.ndjson`, `map.json`, `export.zip` |
| deleted_at | timestamptz? | |

index: (user_id, started_at desc), (result), (world)

### missions.env (รีเซ็ตซิม 2026-12-12 รอบ 3)

spec: `docs/superpowers/specs/2026-12-12-sim-reset-design.md` · **ไม่มีตาราง คอลัมน์ index หรือ migration ใหม่** (ไม่แก้ `schema.sql`, additions ใน `db/index.js` และไม่มี `backend/migrations/postgres/NNN_*.sql` ใหม่)

| คีย์ | ชนิด | ใครเขียน | ความหมาย |
|---|---|---|---|
| `code_commit`, `code_branch` | string \| null | `gitInfo()` ตอนเริ่มรอบ | เดิม |
| `headless` | bool \| null | recorder | เดิม |
| `end_reason` | `"stopped"` \| `"crashed"` \| `"reset"` \| `"finished"` | recorder | `reset` = รอบจบเพราะกดรีเซ็ต · `finished` (2026-12-13) = บันทึก/ทิ้งตอนหุ่นถึงครบโดยซิมยังเปิด |
| `sim_session` | int ≥ 1 | recorder (ค่าจาก ConsoleService) | **ใหม่** ทดลองครั้งที่ X · +1 ต่อผู้ใช้ทุก `POST /sim/start` · ภารกิจเก่าไม่มีคีย์นี้ |
| `attempt` | int ≥ 1 | recorder (ค่าจาก runner) | **ใหม่** รอบที่ N ในครั้งทดลองนั้น · เริ่ม 1 · +1 ทุกครั้งที่รีเซ็ตสำเร็จ · ภารกิจเก่าไม่มีคีย์นี้ |

- นับทุกรอบรวมที่ไม่บันทึก เลขในประวัติจึงข้ามได้
- เลข `sim_session` ถัดไป = `max(ตัวนับในหน่วยความจำของผู้ใช้, env.sim_session ของแถวล่าสุดของผู้ใช้ตาม id รวมแถวที่ soft delete แล้ว) + 1` · อ่านด้วย `SELECT env FROM missions WHERE user_id = ? ORDER BY id DESC LIMIT 1` แล้ว parse ใน JS (ไม่ใช้ JSON SQL เพื่อให้ใช้ได้ทั้งสองฐาน)
- คู่ `(user_id, env.sim_session)` ใช้จัดกลุ่มรอบของครั้งทดลองเดียวกัน (dashboard "จำนวนรอบก่อนสำเร็จ" รอบหน้า)
- ใครอ่าน: `GET /missions` (ส่ง `sim_session`, `attempt` ต่อ item, null ถ้าไม่มี), `GET /missions/:id` (`env` ทั้งก้อน)

### missions.duration_s และเวลารายตัว (หน้ารันซิม 2026-12-13)

spec: `docs/superpowers/specs/2026-12-13-sim-run-page-design.md` · **ไม่มีตาราง คอลัมน์ index หรือ migration ใหม่** (ไม่แก้ `backend/src/db/schema.sql`, additions ใน `db/index.js` และไม่มี `backend/migrations/postgres/NNN_*.sql` ใหม่)

| ค่า | เก็บที่ | ใครเขียน | ใครอ่าน | ความหมาย |
|---|---|---|---|---|
| `duration_s` (เปลี่ยนความหมายเฉพาะแถวใหม่) | `missions.duration_s` | `MissionRecorder.summary()` | `/missions`, `/missions/:id` | หุ่นถึงเป้าหมายครบ `robot_count` → `round((finished - started_at)/1000)` · ไม่ครบ → `round((ended_at - started_at)/1000)` (เดิม) · แถวเก่าไม่แก้ |
| `ended_at` | `missions.ended_at` | recorder | เดิม | ยังเป็นเวลาที่รอบถูกปิดจริง (`/sim/stop`, `/sim/reset`, หรือ `/mission/save`·`/mission/discard` ตอนหุ่นถึงครบ) |
| `goal_elapsed_s` (คำนวณ ไม่เก็บ) | – | `getMission()` ตอนอ่าน | `GET /missions/:id` robots[] | `elapsedSeconds(missions.started_at, mission_robots.reached_goal_at)` ปัด 0.1 · null = ไม่ถึง |
| `finished_at` (สด ไม่เก็บ) | หน่วยความจำ recorder | `observe()` | `/mission/current`, WS | เวลาที่หุ่นตัวสุดท้ายถึง · ภารกิจที่บันทึกแล้วหาได้จาก `max(reached_goal_at)` เมื่อ `result = ok` |

- `env.end_reason` ค่าใหม่ `"finished"`: บันทึกตอนหุ่นถึงครบขณะซิมยังเปิด (ไม่มี migration เพราะ env เป็น TEXT JSON)
- ค่าสวิตช์ "แสดงผังเขาวงกตจริง" อยู่ใน `localStorage['mbot2.mapLayout']` (`'1'`/`'0'`) ของเบราว์เซอร์ ไม่อยู่ในฐานข้อมูล
- ผังสนามอ่านจากไฟล์ `.sdf` ในเครื่องทุกครั้ง (cache ในหน่วยความจำตาม mtime) ไม่เก็บลงฐานข้อมูล

## mission_robots
mission_id · robot_ns · display_name · color · reached_goal_at? · distance_m · battery_end

(ตารางจริงยังไม่มี `battery_end` · `reached_goal_at` = เวลาที่ backend เห็นหุ่นเป็น `GOAL_REACHED` ครั้งแรก ใช้คำนวณเวลารายตัว)

## map.json (ไฟล์ ใน storage)
```json
{
  "version": 1,
  "frame": "world",
  "start": [x, y],
  "goal": { "center": [x, y], "size": [w, h] },
  "junctions": [{ "id": "J1", "at": [x, y], "branches": 3, "first_by": "/mbot1" }],
  "dead_ends": [{ "at": [x, y], "by": "/mbot2" }],
  "edges": [{ "from": "J1", "to": "J2", "path": [[x, y], …], "visitors": ["/mbot1", "/mbot3"] }],
  "exits": [[[x1, y1], [x2, y2]]]
}
```
`visitors[0]` = หุ่นตัวแรกที่ผ่าน → ใช้กำหนดสีเส้น

## log.ndjson (ไฟล์)
หนึ่งบรรทัดต่อเหตุการณ์: `{ "t": 374.2, "ns": "/mbot1", "level": "info|ok|warn|err", "msg": "…", "kind": "junction|dead_end|goal|mode|battery|line_lost|…" }`

## reference_maps
id · user_id · name · source (`mission`, `upload_json`, `upload_sdf`) · mission_id? · file_key · created_at

## lessons
id · order · slug · title · summary · body (markdown) · status (`draft`, `published`) · audience (`all`, `members`) · author_id · updated_at · deleted_at

## lesson_progress
user_id · lesson_id · completed_at

## announcements
id · text · level (`info`, `warn`, `red`) · audience (`all`, `members`, `admins`) · starts_at · ends_at · enabled · created_by

## site_settings (แถวเดียว / key-value)
title · tagline · description · contact_email · contact_line · contact_phone · registration (`open`, `closed` · ค่าเริ่มต้น `open` · `invite` เป็นค่าเก่าที่ migration 004 เปลี่ยนเป็น `open`) · default_role · indexable (bool) · og_image_key · maintenance (bool) · locale · timezone · log_retention_days · consent_retention_days

## security_settings
force_https · admin_2fa · password_min_len · lockout_attempts · lockout_minutes · captcha_after · session_idle_minutes · agent_repair_days (30) · agent_min_version

## invites
code · email · role · created_by · expires_at (7 วัน) · used_at

## audit_log (append-only)
| ฟิลด์ | หมายเหตุ |
|---|---|
| id | bigserial |
| at | timestamptz |
| actor_id | uuid? (null = system) |
| action | เช่น `user.suspend`, `role.change`, `settings.update`, `backup.restore`, `agent.pair`, `auth.failed` |
| target_type, target_id | |
| summary | ข้อความอ่านง่าย |
| before, after | jsonb |
| ip, user_agent | |

- DB user ของแอปมีสิทธิ์ INSERT/SELECT อย่างเดียว · ไม่มี UPDATE/DELETE
- เก็บ ≥1 ปี · ห้ามเก็บรหัสผ่าน token หรือ secret

## consent_records (PDPA)
id · user_id? · anon_id · choices (`{ necessary: true, prefs: bool, analytics: bool }`) · policy_version · at · ip — เก็บ ≥12 เดือน

## backups
id · at · kind (`auto`, `manual`) · size_bytes · locations (`[local, external, cloud]`) · immutable (bool) · ok · error · restore_tested_at?

## agent_releases
version · released_at · notes · checksum · min_supported (bool)

## Mission route analytics

เพิ่ม migration PostgreSQL 002_mission_route_analytics.sql และ 003_route_origins.sql
รวมตารางใน schema mbot2 เป็น 20 ตาราง

- mission_goals — เป้าหมายรายภารกิจ พิกัด ผู้พบ เวลา backend พบ และ goal_key ที่คงที่ในรอบนั้น
- mission_routes — แผนรายหุ่น ลำดับแยก จุดเริ่มจริง node/x/y เป้าหมาย revision และระยะทางคาดการณ์
- route_runs — ผลวิ่งแต่ละครั้ง เวลา ระยะทางที่สังเกตได้ ผลลัพธ์ ชนิดนาฬิกา และแหล่งการวัด
- mission_phase_events — เวลาเปลี่ยนโหมดทั้งทีมและรายหุ่น

missions เพิ่ม expected_goal_count, current_phase, exploration_completed_at,
all_goals_found_at ส่วน mission_robots เพิ่ม assigned_goal_id และ reached_goal_id
เป้าหมายและเส้นทางอ้างข้ามภารกิจไม่ได้
ข้อมูลเส้นทางทั้งหมดบันทึกพร้อมภารกิจเมื่อผู้ใช้กดบันทึกหลังจบรอบ
ไฟล์สำรองเก่าสามารถกู้คืนได้ โดยฟิลด์ analytics ที่ยังไม่มีจะเป็นค่าเริ่มต้นหรือ null

## เข้าสู่ระบบด้วย Google: migration 004 (2026-12-12)

spec: `docs/superpowers/specs/2026-12-12-auth-google-redesign-design.md` · API: ส่วน "บัญชีและ Google" ใน api.md

### สิ่งที่เปลี่ยนในตาราง

| ตาราง | เปลี่ยน | ใครเขียน | ใครอ่าน |
|---|---|---|---|
| `users.password_hash` | `TEXT NOT NULL` → `TEXT` (null ได้) | `createUser` (สมัครด้วยรหัสผ่าน), `/me/password` · Google flow เขียน null | `/auth/login`, `/me/password`, `publicUser` (แปลงเป็น `has_password`) |
| `users.google_sub` | เพิ่ม `TEXT` unique, null ได้ | Google callback เท่านั้น (สร้างบัญชี หรือผูกเมื่อเดิมเป็น null) | Google callback |
| `site_settings` key `registration` | ค่าที่เก็บ `"invite"` → `"open"` · ค่าเริ่มต้นในโค้ดเปลี่ยนเป็น `open` | `PATCH /admin/settings` (รับแค่ `open` / `closed`) | `/auth/register`, Google callback, `GET /site` |

- ไม่มีตารางใหม่ · ไม่แตะตาราง `invites` (ยังอยู่ แต่หน้าเว็บไม่ใช้)
- อีเมลยัง unique ทั้งตาราง **รวมแถว deleted** (SQLite: `UNIQUE COLLATE NOCASE` · Postgres: `users_email_lower_unique`) Google flow จึงต้องค้นหาโดยรวมแถว deleted
- ค่าใน `site_settings.value` เก็บเป็น JSON text เช่น `'"open"'` (มีเครื่องหมายคำพูด)

### Postgres: `backend/migrations/postgres/004_google_login.sql` (ไฟล์ใหม่ ห้ามแก้ 001–003)

```sql
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique ON users (google_sub);
UPDATE site_settings SET value = '"open"' WHERE key = 'registration' AND value = '"invite"';
COMMIT;
```
- รันซ้ำได้ (idempotent) · ต้องอ้าง schema ด้วยคำว่า `mbot2` ตรงๆ เพราะ `test/postgres.test.js` แทนที่ `\bmbot2\b` ด้วย schema ชั่วคราว
- ไม่ต้องเพิ่ม RLS หรือ grant เพราะไม่มีตารางใหม่
- **ตรวจตอนเปิด backend**: `assertSchemaCurrent(db)` (ใน `src/db/postgres.js`) ถ้า `db.kind === 'postgres'` และไม่พบคอลัมน์ `users.google_sub` ใน `information_schema.columns` ของ schema ปัจจุบัน ให้ throw
  `ฐานข้อมูล Supabase ยังไม่มีคอลัมน์ users.google_sub: ต้องรัน migration 004 ก่อน (backend/migrations/postgres/004_google_login.sql)`
  - เรียกใน `src/index.js` และ `scripts/create-owner.js` หลัง `openConfiguredDb`
  - **ห้ามใส่ไว้ใน `openPostgres`** เพราะ `test/postgres.test.js` และขั้นตอนรัน migration จริงต้องเปิด connection ได้ก่อน 004 จะถูกรัน

### SQLite: `src/db/schema.sql` + `src/db/index.js`

- `schema.sql` (ฐานใหม่): ในตาราง `users` เปลี่ยนเป็น `password_hash TEXT,` และเพิ่ม `google_sub TEXT UNIQUE,` ไว้ในคำสั่ง `CREATE TABLE` เลย
  - **ห้าม** เพิ่ม `CREATE INDEX … ON users(google_sub)` แยกใน `schema.sql` เพราะไฟล์นี้รันกับฐานเก่าก่อน rebuild และจะล้มเพราะยังไม่มีคอลัมน์
- `index.js` (ฐานเก่า): หลัง `sqlite.exec(SCHEMA)` ถ้า `PRAGMA table_info(users)` บอกว่า `password_hash` ยัง `notnull = 1` หรือยังไม่มี `google_sub` ให้ rebuild ตาราง `users` ครั้งเดียว
  1. `PRAGMA foreign_keys = OFF` (ต้องอยู่นอก transaction)
  2. `BEGIN` → `CREATE TABLE users_new (...)` ตามนิยามใหม่ → `INSERT INTO users_new (<คอลัมน์เดิม>) SELECT <คอลัมน์เดิม> FROM users` → `DROP TABLE users` → `ALTER TABLE users_new RENAME TO users`
  3. `UPDATE site_settings SET value = '"open"' WHERE key = 'registration' AND value = '"invite"'`
  4. `PRAGMA foreign_key_check` ต้องว่าง ไม่อย่างนั้น `ROLLBACK` แล้ว throw → `COMMIT`
  5. `PRAGMA foreign_keys = ON`
  - ตารางที่อ้าง `users(id)` (sessions, suspensions, missions, …) ต้องยังใช้ได้และข้อมูลครบหลัง rebuild

### ระบบสำรองข้อมูล

- `LEGACY_COLUMN_DEFAULTS` ใน `src/system/backups.js` เพิ่ม `users: { google_sub: null }` เพื่อให้ไฟล์สำรองก่อน 004 ยังกู้คืนได้
- ไฟล์สำรองเก่ามี `password_hash` ครบทุกแถวอยู่แล้ว จึงไม่ต้องมีค่าเริ่มต้นของคอลัมน์นี้

## สมัครด้วยอีเมล: migration 005 (2026-12-12 รอบ 2)

spec: `docs/superpowers/specs/2026-12-12-signup-email-otp-design.md` · API: ส่วน "สมัครด้วยอีเมล + ตั้งชื่อที่แสดง" ใน api.md

### สิ่งที่เปลี่ยน

| ตาราง/คอลัมน์ | เปลี่ยน | ใครเขียน | ใครอ่าน |
|---|---|---|---|
| `users.email_verified_at` | เพิ่ม `TEXT` null ได้ · แถวเดิม = null | `createUser` (complete, Google สร้างบัญชี), `linkGoogleSub` (กฎ b2) | กฎ b1/b2 ของ Google, `publicUser` → `email_verified` |
| `users.needs_display_name` | เพิ่ม `INTEGER NOT NULL DEFAULT 0 CHECK (needs_display_name IN (0, 1))` · แถวเดิม = 0 | `createUser` (1 สำหรับ complete และ Google สร้างบัญชี), `PATCH /me` (0) | `publicUser` → `needs_display_name` |
| `email_signups` | ตารางใหม่ | send-code (upsert/ลบเมื่อส่งไม่สำเร็จ/ลบแถวเก่า), verify-code (attempts, token), complete (ลบ) | verify-code, complete |

`createUser` รับพารามิเตอร์เพิ่ม `emailVerifiedAt = null`, `needsDisplayName = false` (ค่าเริ่มต้นคงพฤติกรรมเดิมของ `create-owner` และเทสเก่า)

### ตาราง `email_signups` (ข้อมูลชั่วคราว ไม่มี FK)

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| email | TEXT PRIMARY KEY | `trim().toLowerCase()` · 1 แถวต่ออีเมล |
| code_hash | TEXT NOT NULL | `scrypt$salt$key` จาก `hashPassword(code)` · ห้ามเก็บรหัสตรงๆ |
| sent_at | TEXT NOT NULL | ISO 8601 UTC · ใช้ทั้ง cooldown 60 วินาทีและลบแถวเก่า 24 ชม. |
| expires_at | TEXT NOT NULL | `sent_at + 10 นาที` |
| attempts | INTEGER NOT NULL DEFAULT 0 | `CHECK (attempts BETWEEN 0 AND 5)` |
| verified_at | TEXT | ตั้งเมื่อรหัสถูก |
| token_hash | TEXT UNIQUE | sha256 hex ของ `signup_token` · null ก่อนยืนยัน |
| token_expires_at | TEXT | `verified_at + 30 นาที` |

- index: PK (`email`), unique (`token_hash`; null หลายแถวได้ทั้ง SQLite และ Postgres), `email_signups_sent_at` บน (`sent_at`) สำหรับลบแถวเก่า
- เวลาเก็บเป็น ISO string เหมือนตารางอื่น จึงเทียบด้วย `<`/`>` ได้ทั้งสองฐาน
- แถวของอีเมลที่มีบัญชีแล้ว (แถวหลอก) หน้าตาเหมือนแถวปกติทุกคอลัมน์ ห้ามมีคอลัมน์บอกความต่าง
- **ไม่อยู่ใน `RESTORE_TABLES`** (ไม่สำรอง ไม่กู้คืน) และไม่มีใน audit

### Postgres: `backend/migrations/postgres/005_email_signup.sql` (ไฟล์ใหม่ ห้ามแก้ 001–004)

```sql
-- Email sign-up with a one-time code (2026-12-12): verified emails, first-login display name,
-- and short-lived pending sign-ups. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS needs_display_name INTEGER NOT NULL DEFAULT 0
  CHECK (needs_display_name IN (0, 1));
CREATE TABLE IF NOT EXISTS email_signups (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  verified_at TEXT,
  token_hash TEXT UNIQUE,
  token_expires_at TEXT
);
CREATE INDEX IF NOT EXISTS email_signups_sent_at ON email_signups (sent_at);
ALTER TABLE email_signups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON email_signups FROM PUBLIC;
COMMIT;
```
- รันซ้ำได้: `ADD COLUMN IF NOT EXISTS` ข้ามทั้ง clause รวม CHECK เมื่อมีคอลัมน์แล้ว
- อ้าง schema ด้วย `mbot2` ตรงๆ (เทสแทนที่ `\bmbot2\b` ด้วย schema ชั่วคราว)
- RLS + REVOKE ตามแบบ 002 (backend ใช้ role เจ้าของตาราง จึงไม่ถูก RLS บล็อก)
- จำนวนตารางใน schema กลายเป็น 21 (`openPostgres` เช็ก ≥ 20 อยู่แล้ว ไม่ต้องแก้)
- **ตรวจตอนเปิด backend**: `assertSchemaCurrent(db)` ตรวจทีละรายการ แล้ว throw ข้อความของรายการแรกที่ขาด
  1. `users.google_sub` → ข้อความเดิมของ 004
  2. `users.needs_display_name` และ `email_signups.token_hash` → `ฐานข้อมูล Supabase ยังไม่มีส่วนของการสมัครด้วยอีเมล: ต้องรัน migration 005 ก่อน (backend/migrations/postgres/005_email_signup.sql)`

### SQLite: `src/db/schema.sql` + `src/db/index.js`

- `schema.sql` (ฐานใหม่)
  - ใน `CREATE TABLE users` เพิ่ม `email_verified_at TEXT,` และ `needs_display_name INTEGER NOT NULL DEFAULT 0 CHECK (needs_display_name IN (0, 1)),` (ก่อน `created_at`)
  - เพิ่ม `CREATE TABLE IF NOT EXISTS email_signups (...)` นิยามเดียวกับ Postgres และ `CREATE INDEX IF NOT EXISTS email_signups_sent_at ON email_signups(sent_at);` (ปลอดภัยเพราะเป็นตารางใหม่)
- `index.js` (ฐานเก่า): เพิ่มใน `additions`
  ```js
  users: {
    email_verified_at: 'TEXT',
    needs_display_name: 'INTEGER NOT NULL DEFAULT 0 CHECK (needs_display_name IN (0, 1))',
  },
  ```
  - ลำดับใน `openDb` คงเดิม: `exec(SCHEMA)` → `upgradeUsersTable` (ฐานก่อน 004 จะ rebuild ด้วยนิยามใหม่ที่มีคอลัมน์ 005 แล้ว คอลัมน์ใหม่ได้ค่า default) → `additions`
  - `upgradeUsersTable` คัดลอกเฉพาะคอลัมน์เดิมอยู่แล้ว ไม่ต้องแก้

### ระบบสำรองข้อมูล

- `LEGACY_COLUMN_DEFAULTS.users` เพิ่ม `email_verified_at: null`, `needs_display_name: 0` → ไฟล์สำรองก่อน 005 กู้คืนได้ และผู้ใช้เดิมไม่เห็นหน้าตั้งชื่อ
- `email_signups` ไม่อยู่ใน `RESTORE_TABLES` (คงรายการเดิม)

## daily_visits: migration 006 (2026-12-13)

spec: `docs/superpowers/specs/2026-12-13-owner-dashboard-design.md` ข้อ 6 · API: ส่วน "Dashboard เจ้าของระบบ" ใน api.md

### ตาราง `daily_visits` (ตัวเลขรวมต่อวัน ไม่มีข้อมูลรายบุคคล)

| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| day | TEXT PRIMARY KEY `CHECK (length(day) = 10)` | วันตามปฏิทินไทย (UTC+7) `YYYY-MM-DD` เป็นป้ายวันที่ ไม่ใช่ timestamp |
| members | INTEGER NOT NULL DEFAULT 0 `CHECK (members >= 0)` | บัญชีที่ใช้งานในวันนั้น (ทุกบทบาท นับครั้งแรกของวันต่อบัญชี) |
| trials | INTEGER NOT NULL DEFAULT 0 `CHECK (trials >= 0)` | session guest ที่สร้างสำเร็จในวันนั้น |
| trial_signups | INTEGER NOT NULL DEFAULT 0 `CHECK (trial_signups >= 0)` | บัญชีใหม่ที่สร้างขณะมี session guest ที่ยังไม่หมด |

- ไม่มี IP, user id, token · index = PK อย่างเดียว · เก็บถาวร
- เขียนด้วยคำสั่งเดียว (ทั้งสองฐาน) ผ่าน `bumpDailyVisit(db, field, day)` ใน `src/db/visits.js`:
  `INSERT INTO daily_visits (day, <field>) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET <field> = daily_visits.<field> + 1`
  `field` ต้องอยู่ใน whitelist `members`, `trials`, `trial_signups`

| ใครเขียน | คอลัมน์ | เมื่อ |
|---|---|---|
| `auth/sessions.js` `userForToken` | members | `UPDATE users SET last_seen_at … WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < <เที่ยงคืนไทยวันนี้ เป็น UTC>)` เปลี่ยน 1 แถว |
| `POST /auth/trial` | trials | สร้าง session guest สำเร็จ |
| `POST /auth/signup/complete`, Google callback (สร้างบัญชี) | trial_signups | มีคุกกี้ guest ที่ใช้ได้ |

ใครอ่าน: `admin/dashboard.js` (dashboard + CSV)

### index ใหม่บนตารางเดิม
`audit_action_at ON audit_log (action, at)` สำหรับคิวรี dashboard (funnel, ล็อกอินล้มเหลว, เปลี่ยนบทบาท, กิจกรรมสำคัญ)

### Postgres: `backend/migrations/postgres/006_daily_visits.sql` (ไฟล์ใหม่ ห้ามแก้ 001–005)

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
- `assertSchemaCurrent` รายการที่ 3: ไม่มี `daily_visits.trials` → `ฐานข้อมูล Supabase ยังไม่มีตาราง daily_visits: ต้องรัน migration 006 ก่อน (backend/migrations/postgres/006_daily_visits.sql)`
- จำนวนตารางใน schema = 22

### SQLite: `src/db/schema.sql`
- เพิ่ม `CREATE TABLE IF NOT EXISTS daily_visits (...)` นิยามเดียวกัน และ `CREATE INDEX IF NOT EXISTS audit_action_at ON audit_log(action, at);`
- ไม่ต้องแก้ `additions` ใน `db/index.js`

### ระบบสำรองข้อมูล
- `RESTORE_TABLES` เพิ่ม `daily_visits` (ท้ายรายการ)
- `NEW_MISSION_TABLES` เปลี่ยนชื่อเป็น `OPTIONAL_TABLES` และเพิ่ม `daily_visits` → ไฟล์สำรองก่อน 006 กู้คืนได้ (ตารางว่าง)

## users.tour_done_at: migration 007 (2026-12-13)

spec: `docs/superpowers/specs/2026-12-13-guest-trial-tour-design.md` ข้อ 6 · API: ส่วน "ลองใช้แบบ guest และทัวร์คอนโซล" ใน api.md

| คอลัมน์ | ชนิด | ใครเขียน | ใครอ่าน |
|---|---|---|---|
| `users.tour_done_at` | TEXT null ได้ · แถวเดิม = null | `POST /me/tour/done` (ครั้งแรกเท่านั้น `WHERE tour_done_at IS NULL`) | `publicUser` → user object |

### Postgres: `backend/migrations/postgres/007_tour_done.sql` (ไฟล์ใหม่ ห้ามแก้ 001–006)
```sql
-- Console tour (2026-12-13): remember when a member finished or skipped the tour. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_done_at TEXT;
COMMIT;
```
- `assertSchemaCurrent` รายการที่ 4: ไม่มี `users.tour_done_at` → `ฐานข้อมูล Supabase ยังไม่มีคอลัมน์ users.tour_done_at: ต้องรัน migration 007 ก่อน (backend/migrations/postgres/007_tour_done.sql)`

### SQLite
- `schema.sql`: `CREATE TABLE users` เพิ่ม `tour_done_at TEXT,` ก่อน `created_at`
- `db/index.js` `additions.users` เพิ่ม `tour_done_at: 'TEXT'`

### ระบบสำรองข้อมูล
`LEGACY_COLUMN_DEFAULTS.users` เพิ่ม `tour_done_at: null`

### session guest (ไม่อยู่ในฐานข้อมูล)
- อยู่ใน `Map` ของ backend (`src/auth/trials.js`) key = sha256 ของ token · ค่า = เวลาหมดอายุเท่านั้น · หายเมื่อ restart
- ไม่มีแถวใน `users` หรือ `sessions` · ไม่เก็บ IP/UA
