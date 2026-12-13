# หน้ารันซิมและคอนโซล: ผังเขาวงกต, หยุดเวลาเมื่อถึงครบ, รีเซ็ตหลังจบ, เวลารายตัว (design)

วันที่ 13 ธ.ค. 2569 · branch `feature/sim-run-page` · สถานะ: ผู้ใช้อนุมัติแล้ว 13 ธ.ค. 2569 (ข้อ 13)
contract กลาง: `docs/api.md` ส่วน "หน้ารันซิมและคอนโซล (2026-12-13)" · `docs/data-model.md` ส่วน "missions.duration_s และเวลารายตัว (2026-12-13)"
ต่อยอดจาก: `docs/superpowers/specs/2026-12-12-sim-reset-design.md` (state `resetting`, `POST /sim/reset`, `ResetDialog`, saver)

## 1. เป้าหมาย

1. **ดูผังเขาวงกตก่อนรัน**: หน้าเชื่อมหุ่น (`/console/connect`) แสดงภาพมุมบนของสนามที่เลือก (เส้นดำ กำแพง จุดเริ่ม เป้าหมาย) อ่านจากไฟล์ `.sdf` ของสนามในรายการที่ backend อนุญาต
2. **นาฬิกาหยุดเองเมื่อหุ่นถึงเป้าหมายครบทุกตัว** แม้ยังไม่กด "จบภารกิจ" · ใช้นาฬิการวมเดิมในหัวภารกิจ แค่หยุดที่เวลาที่ตัวสุดท้ายถึง
3. **ปุ่ม 4 ปุ่ม: จบภารกิจ / บันทึก / ทิ้งผล / รีเซ็ตซิม** (ไม่มีปุ่มปิดซิมแยก "จบภารกิจ" = ปิดซิมเหมือนเดิม) · เมื่อหุ่นถึงครบ บันทึก/ทิ้งผลได้ทันทีโดยซิมยังเปิด แล้วรีเซ็ตต่อได้ · ทุกปุ่มมีป๊อปอัปยืนยัน · รีเซ็ตผ่าน `POST /sim/reset` เดิมเท่านั้น
4. **เวลาของหุ่นแต่ละตัว** = จากเริ่มภารกิจถึงตอนหุ่นตัวนั้นถึงเป้าหมาย · แสดงสดบนการ์ดหุ่น และในหน้ารายละเอียดภารกิจที่บันทึกแล้ว · เวลารวมใช้ของเดิม (`duration_s` + นาฬิกาหัวภารกิจ)
5. **สวิตช์ "แสดงผังเขาวงกตจริง"** บนแผนที่สดและแผนที่ในประวัติ ใช้ข้อมูลผังชุดเดียวกับข้อ 1 · ปิดเป็นค่าเริ่มต้น · จำค่าไว้ในเบราว์เซอร์

## 2. ไม่ทำในรอบนี้

- อัปโหลด/เลือก "แผนที่อ้างอิง" เอง (`/reference-maps`) และโหมด "แผนที่เต็มอย่างเดียว" ใน decisions §4 · รอบนี้ใช้ไฟล์สนามของซิมเท่านั้น
- ประมาณเวลาที่ควรใช้ต่อเส้นทาง (ผู้ใช้ขอพักไว้)
- จบภารกิจอัตโนมัติเมื่อถึงครบ (นาฬิกาหยุด แต่การบันทึกยังรอผู้ใช้กด)
- เก็บค่าสวิตช์ผังไว้ในบัญชี (ฝั่ง server) · ตาราง คอลัมน์ หรือ migration ใหม่
- เวลารายตัวในหน้ารายการประวัติ (`HistoryList`) และใน CSV
- นับเวลาจากตอนที่หุ่นแต่ละตัวถูกปล่อย (release delay) · นับจากเริ่มภารกิจทุกตัวตามที่ผู้ใช้กำหนด
- แก้โค้ดหุ่นใน `~/ros2_ws`

## 3. ทางเลือกที่พิจารณา

### 3.1 แหล่งข้อมูลผัง (ข้อ 1 และ 5)
- **A. backend อ่าน `.sdf` ของสนามแล้วแปลงเป็นรายการสี่เหลี่ยม (เลือก)** · ไฟล์อยู่ในเครื่องที่ backend รันอยู่แล้ว (`worldDirs(wsPath).installed` คือไฟล์ที่ launch เปิดจริง) · ชื่อสนามตรวจกับ `listWorlds()` เดิม · ไม่ต้องมี dependency (ไฟล์สร้างจาก generator มีแต่ `<visual>` + `<box>` + `<pose>` แนวแกน) · ทั้งหน้าตัวอย่างและแผนที่สดใช้ endpoint เดียว
- B. ใช้ไฟล์ `*_answer.svg` ที่ทีมหุ่นวาดไว้: มีแค่บางสนาม (3 จาก 5) และพิกัดไม่ตรงกับ frame ของหุ่น วางซ้อนไม่ได้
- C. ให้หุ่น publish ผังผ่าน ROS: ต้องแก้โค้ดหุ่น และดูก่อนรันซิมไม่ได้ (ยังไม่มีโหนด)

พิกัด: team state ของ `team_coordinator` ใช้ frame ของ Gazebo (`map_frame = { east: '+x', north: '+y', distance_unit: 'm' }` และ `_world_pose()` แปลง odom เป็นพิกัด spawn ใน Gazebo) จึงวางผังซ้อนเส้นหุ่นได้ตรงโดยไม่ต้องแปลง

### 3.2 บันทึก/ทิ้งผลโดยไม่ปิดซิม (ข้อ 3)
ปัญหา: บันทึก/ทิ้งผลทำได้เฉพาะรอบที่ `ended` และวิธีเดียวที่ทำให้ `ended` ระหว่างซิมวิ่งคือปิดซิม จึงบันทึกแล้วรีเซ็ตต่อไม่ได้
- **B. `/mission/save` และ `/mission/discard` รับรอบที่หุ่นถึงครบแล้ว (`recording` + `finished_at`) โดย backend ปิดรอบให้เองในคำขอเดียว (เลือก)** · ไม่มี endpoint ใหม่ · atomic (บันทึกล้ม = รอบยังอยู่ กดใหม่ได้) · ตรงกับ UI ที่เปิดบันทึก/ทิ้งผลเฉพาะเมื่อถึงครบ
- A. endpoint `POST /mission/end` แยก แล้วหน้าเว็บเรียก end → save (แบบร่างก่อนหน้า): UI ใหม่ไม่มีจังหวะ "จบแต่ยังไม่ปิดซิม" แล้ว จึงเพิ่ม contract โดยไม่จำเป็น และไม่ atomic → **ตัดออก**
- รอบที่ปิดด้วยวิธีนี้ `env.end_reason = "finished"` (ค่าใหม่)
- "จบภารกิจ" = `/sim/stop` เหมือนเดิม · ตอนผลค้างและหุ่นถึงครบ หน้าเว็บเรียก save|discard ก่อนแล้วค่อย `/sim/stop`
- `reset_available === false` → แค่ปุ่มรีเซ็ตซิมจาง (ข้อความเดิม)

### 3.3 นาฬิกาหยุดและเวลารายตัว (ข้อ 2 และ 4)
- **เลือก:** ข้อมูลมีอยู่แล้ว `recorder.goalAt[ns]` (เวลาที่ backend เห็นหุ่นเป็น `GOAL_REACHED` ครั้งแรก) และ `mission_robots.reached_goal_at` · เพิ่มแค่ค่าที่คำนวณ: `finished_at`, `goal_elapsed_s` · **ไม่มี migration** และภารกิจเก่าได้เวลารายตัวทันที
- ทางอื่น: เก็บคอลัมน์ `goal_elapsed_s` ใน `mission_robots` → ซ้ำซ้อนกับ `reached_goal_at - started_at` ต้องมี migration โดยไม่ได้อะไรเพิ่ม
- `GOAL_REACHED` เป็นสถานะสุดท้ายของ `maze_solver` (`control_loop.py` จอดแล้ว return ทุกรอบ) หุ่นที่จอดต่อแถวหลังเพื่อนที่เป้าหมายก็เข้า `GOAL_REACHED` · `goalAt` บันทึกครั้งแรกครั้งเดียว

## 4. ลำดับการทำงาน

```
หน้าเชื่อมหุ่น: เลือกสนาม → GET /sim/worlds/:world/layout → WorldPreview
รันซิม → หน้าควบคุม (เหมือนเดิม) · สวิตช์ผัง → GET /sim/worlds/:world/layout (cache ในหน้า) → MazeMap วาดผังใต้เส้นหุ่น
หุ่นถึงเป้าหมายครบ → recorder.finishedMs = now → mission.finished_at → นาฬิกาหยุด + Notice เขียว + บันทึก/ทิ้งผลกดได้
ยังไม่ถึงครบ:  จบภารกิจ → ยืนยัน → POST /sim/stop → หน้าซิมจบ (บันทึก/ทิ้งผลแบบเดิม) · รีเซ็ตซิม → ResetDialog → POST /sim/reset { save }
ถึงครบ ผลค้าง: บันทึก → ยืนยัน (ชื่อแผนที่) → POST /mission/save (backend ปิดรอบ end_reason "finished" แล้วบันทึก) → ซิมยังเปิด อยู่หน้าเดิม
               ทิ้งผล → ยืนยัน → POST /mission/discard → ซิมยังเปิด อยู่หน้าเดิม
               จบภารกิจ → ป๊อปอัป: บันทึกแล้วจบ | ทิ้งผลแล้วจบ | ยกเลิก → save|discard → POST /sim/stop → หน้า "ซิมปิดแล้ว"
               รีเซ็ตซิม → ResetDialog (เดิม) → POST /sim/reset { save }
บันทึก/ทิ้งแล้ว ซิมยังเปิด: จบภารกิจ → ยืนยัน → POST /sim/stop · รีเซ็ตซิม → ยืนยัน "เริ่มรอบใหม่?" → POST /sim/reset { save: false }
หยุดทุกตัว (แถบล่าง) → POST /sim/stop ทันทีแบบเดิม
```

## 5. State

### recorder (`missions/recorder.js`)
- ฟิลด์ใหม่ `finishedMs` (ล้างใน `discard()`)
- `observe()`: หลังบันทึก `goalAt` ถ้า `finishedMs === null` และจำนวน `goalAt` ≥ `meta.robotCount` → `finishedMs = now()` (เงื่อนไขเดียวกับ `result() === 'ok'`)
- `status()` เพิ่ม `finished_at` และ `goal_elapsed_s`
- `summary().duration_s` = `round(((finishedMs ?? endedMs ?? now) - startedMs) / 1000)` · `ended_at` ยังเป็นเวลากดจบจริง
- helper ใหม่ export `elapsedSeconds(fromIso, toIso)` → number ปัด 0.1 วินาที (ติดลบ → 0) หรือ `null` ถ้าค่าใดไม่ใช่เวลาที่ parse ได้ · ใช้ทั้ง recorder และ repo

### recorder: เมธอดเพิ่ม
- `canClose()` → `phase === 'ended' || (phase === 'recording' && finishedMs !== null)`
- `closeIfFinished()` → ถ้า `recording` และ `finishedMs !== null` → `end('finished')`

### saver และ route บันทึก/ทิ้งผล (`missions/saver.js`, `missions/routes.js`)
- `/mission/save`: ลำดับเช็กเดิม แต่ `NOT_ENDED` ใช้ `!recorder.canClose()` แทน `phase !== 'ended'` · `saver.save()` ทำเหมือนกัน และเรียก `recorder.closeIfFinished()` **หลัง** ผ่าน `SAVING`, `canClose`, `assertCanSave` (และหลังตรวจ `map_name` ใน route) ก่อนเรียก `summary()`
- `/mission/discard`: `recording` ที่ `canClose()` เป็น false → 409 `RUNNING` (เดิม) · `recording` ที่ถึงครบ → `recorder.discard()` ได้
- `/sim/reset` ไม่เปลี่ยน (`recorder.end('reset')` ใช้กับรอบที่ยัง recording)
- ไม่แตะ runner, store, ROS · `ConsoleService` ไม่เปลี่ยน

### หน้าควบคุม: สถานะหัวภารกิจ → ปุ่ม (คำนวณด้วย `headState(sim, mission)`)

ปุ่มเรียงซ้ายไปขวา: **จบภารกิจ · บันทึก · ทิ้งผล · รีเซ็ตซิม** แสดงครบทุกสถานะที่มีหัวภารกิจ · ✓ = กดได้ · จาง = แสดงแต่ `disabled` · **ทุกปุ่มเปิดป๊อปอัปยืนยันก่อนเสมอ** (ชนิดป๊อปอัปดูข้อ 9)

| key | เงื่อนไข | pill · นาฬิกา | จบภารกิจ | บันทึก | ทิ้งผล | รีเซ็ตซิม |
|---|---|---|---|---|---|---|
| `preparing` | sim `building`/`launching` | ฟ้า "กำลังเตรียมซิม" · จาก `sim.started_at` | ✓ P1 | จาง | จาง | จาง |
| `running` | sim `running` · mission `recording` · ไม่มี `finished_at` | ส้ม "กำลังวิ่ง" · เดิน | ✓ P1 | จาง | จาง | ✓ P5 |
| `finished` | sim `running` · mission `recording` + `finished_at` **หรือ** mission `ended` | เขียว "ถึงเป้าหมายครบทุกตัว" (ended: ตามผล) · หยุด | ✓ P2 | ✓ P3 | ✓ P4 | ✓ P5 |
| `handled` | sim `running` · mission `idle` (บันทึก/ทิ้งแล้ว หรือรีเซ็ตล้ม) | เทา "รอเริ่มรอบใหม่" · ซ่อน | ✓ P1 | จาง | จาง | ✓ P6 |
| `resetting` | sim `resetting` | ฟ้า "กำลังรีเซ็ต" (เดิม) · ซ่อน | ✓ P1 | จาง | จาง | จาง |
| `stopping` | sim `stopping` | เหลือง "กำลังหยุด" (เดิม) | จาง | จาง | จาง | จาง |
| `ended` (หน้าซิมจบ) | sim ไม่ active · mission `ended` | ตามผล "จบแล้ว · …" (เดิม) · หยุด | จาง | ✓ P3 | ✓ P4 | จาง |
| `closed` | sim ไม่ active · mission `idle` · เพิ่งกด "บันทึก/ทิ้งผลแล้วจบ" ในหน้านี้ | `Gate` "ซิมปิดแล้ว" (ข้อ 9) | – | – | – | – |

- นาฬิกาที่หยุด = `finished_at` ?? `ended_at` ลบ `started_at`
- รีเซ็ตซิมจางเพิ่มเมื่อ `reset_available === false` (ข้อความเดิม "รีเซ็ตยังใช้ไม่ได้: โค้ดหุ่นยังไม่มีบริการรีเซ็ต")
- สิทธิ์: ไม่มี `console.stop` → ซ่อน จบภารกิจ/รีเซ็ตซิม · ไม่มี `console.use` → ซ่อน บันทึก/ทิ้งผล และ P2 เหลือแค่ "จบภารกิจ" (`/sim/stop`, ผลค้างไว้)
- `closed` อยู่ใน state ของหน้า (ไม่มีใน server) · reload แล้วกลับเป็น Gate เดิม "ยังไม่มีภารกิจที่กำลังทำ"
- ระหว่างส่งคำขอ ทุกปุ่มบนหัวจาง (busy)

## 6. API contract

prefix `/api/v1` · error รูปแบบ `{ error: { code, message, fields? } }` · ทุก endpoint ใหม่ใช้ `requirePerm` จึงปฏิเสธ guest (trial) ด้วย 403 `TRIAL_NOT_ALLOWED` และผู้ไม่ล็อกอินด้วย 401 อัตโนมัติ · ไม่มี endpoint ไหนเป็นรายการ จึงไม่มี pagination

### 6.1 `GET /sim/worlds/:world/layout` · `console.use` (ใหม่)

ผังมุมบนของสนามในซิม อ่านจาก `<wsPath>/install/mbot2_description/share/mbot2_description/worlds/<world>.sdf`

response 200:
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

| ฟิลด์ | ชนิด / หน่วย | ความหมาย |
|---|---|---|
| `frame` | `"world"` | frame ของ Gazebo: +x = ตะวันออก, +y = เหนือ · ตรงกับ team state ของหุ่น |
| `bounds` | ม. \| null | กรอบที่ครอบทุกรูป (คิดมุมหลังหมุนแล้ว) · null เมื่อไม่มีรูปเลย |
| แต่ละรูป | `x`, `y` ม. (จุดกลาง) · `w` ม. (ยาวตามแกน x ก่อนหมุน) · `h` ม. (ตามแกน y ก่อนหมุน) · `yaw` เรเดียน ทวนเข็มจาก +x | สี่เหลี่ยมมุมบน · ทุกค่าปัด 3 ตำแหน่ง |
| `lines` | array | เส้นดำที่หุ่นวิ่งตาม |
| `walls` | array | กำแพง/ที่กั้นทางตัน |
| `starts`, `goals` | array | แผ่นจุดเริ่ม (ฟ้า) และแผ่นเป้าหมาย (แดง) · มีได้หลายแผ่น |

กติกาแปลงไฟล์ (ใน `sim/worldLayout.js`):
1. ตัด `<!-- … -->` ทิ้ง แล้วไล่ tag ด้วย tokenizer ง่ายๆ (ไม่เพิ่ม dependency)
2. ใช้เฉพาะ `<visual>` ที่ `<geometry>` เป็น `<box><size>sx sy sz</size>` · geometry แบบอื่น, `<collision>`, `<include>`, `<light>` ไม่สนใจ
3. ตำแหน่ง = ประกอบ `<pose>x y z roll pitch yaw</pose>` ที่เป็นลูกโดยตรงของ `model` (รวม model ซ้อน) → `link` → `visual` แบบ 2 มิติ (x, y, yaw) · ไม่มี pose = 0 · ไม่สน attribute `relative_to` · ถ้า |roll| หรือ |pitch| ของชั้นใดเกิน 0.01 → ข้ามรูปนั้น
4. สี = `<material><diffuse>r g b a` (ไม่มี → `<ambient>`, ไม่มีทั้งคู่ → ไม่รู้สี)
5. จัดชนิดตามลำดับ: `sz ≥ 0.02` → `walls` · `max(r,g,b) ≤ 0.15` → `lines` · `r ≥ 0.6 && g ≤ 0.3 && b ≤ 0.3` → `goals` · `b ≥ 0.6 && r ≤ 0.3 && g ≤ 0.7` → `starts` · อื่นๆ (พื้น ป้ายสีอื่น ไม่รู้สี) ข้าม
6. ไฟล์ใหญ่เกิน 2 MB หรือรูปรวมเกิน 10,000 → 422 · cache ผลในหน่วยความจำตาม `(world, mtimeMs, size)`

errors:
| status | code | เมื่อ |
|---|---|---|
| 401 | UNAUTHENTICATED | ไม่ได้ล็อกอิน |
| 403 | FORBIDDEN / TRIAL_NOT_ALLOWED | ไม่มี `console.use` / guest |
| 404 | NOT_FOUND | `world` ไม่อยู่ใน `listWorlds()` (รวมชื่อที่มี `/`, `..`, ตัวอักษรนอก `[A-Za-z0-9_]`) หรือไฟล์หายระหว่างอ่าน · message "ไม่พบสนามนี้" |
| 422 | WORLD_UNREADABLE | ไฟล์ใหญ่เกิน 2 MB, รูปเกิน 10,000 หรืออ่านไฟล์ไม่ได้ · message "อ่านผังของสนามนี้ไม่ได้" |
| 503 | MAINTENANCE | โหมดปิดปรับปรุง (เดิม) |

ไฟล์อ่านได้แต่ไม่มีรูปที่รู้จัก → 200 ทุก array ว่าง และ `bounds: null` (หน้าเว็บแสดงสถานะว่าง)

### 6.2 `POST /mission/save` และ `POST /mission/discard` (เงื่อนไขเปลี่ยน · path/perm/body/response เดิม)

- `POST /mission/save` · `console.use` · `{ map_name?: string|null }` → 201 `{ id }` · เพิ่ม: รับรอบที่ `phase === "recording"` และ `finished_at !== null` ด้วย (backend ปิดรอบเป็น `end_reason: "finished"` แล้วบันทึกในคำขอเดียว) · ซิมไม่ถูกแตะ
- `POST /mission/discard` · `console.use` → 204 · เพิ่ม: รับรอบ `recording` ที่ `finished_at !== null`
- errors เดิมทั้งหมด:
  - save: 409 `SAVING` · 409 `NOT_ENDED` (idle หรือ recording ที่ยังไม่ถึงครบ) · 403 `FORBIDDEN` (รอบของคนอื่นโดยไม่มี `data.view`) · 400 `VALIDATION` (`map_name` > 60)
  - discard: 409 `SAVING` · 409 `RUNNING` (recording ที่ยังไม่ถึงครบ)
- audit เดิม (`mission.save`) · discard ไม่มี audit (เดิม)
- **ไม่มี** `POST /mission/end` (ตัดออกจากแบบร่าง)

### 6.3 mission object (`GET /mission/current`, WS `snapshot.mission`) เพิ่ม 2 ฟิลด์

```json
{ "phase": "recording", "world": "MapReal1", "robot_count": 2, "started_at": "2026-12-13T08:00:00.000Z",
  "ended_at": null, "finished_at": "2026-12-13T08:02:13.400Z", "started_by": "u_123",
  "sim_session": 3, "attempt": 1, "result": "ok",
  "goal_at": { "mbot1": "2026-12-13T08:01:25.100Z", "mbot2": "2026-12-13T08:02:13.400Z" },
  "goal_elapsed_s": { "mbot1": 85.1, "mbot2": 133.4 }, "analysis": { "…": "…" } }
```

| ฟิลด์ | ชนิด | ความหมาย |
|---|---|---|
| `finished_at` | ISO 8601 UTC \| null | เวลาที่ backend เห็นหุ่นตัวสุดท้ายถึงเป้าหมาย (ครบ `robot_count`) · null = ยังไม่ครบ หรือ `phase === 'idle'` · ตั้งครั้งเดียวต่อรอบ |
| `goal_elapsed_s` | object `{ [robot_ns]: number }` | วินาที (ปัด 0.1) จาก `started_at` ถึง `goal_at[ns]` · มีเฉพาะหุ่นที่ถึงแล้ว · `{}` เมื่อ idle |

ความแม่นยำ: เวลาเป็น wall clock ที่ backend สังเกตจาก `/maze_team/state` (ไม่ใช่ `/clock` ของซิม) คลาดได้ราวรอบส่ง state ของ coordinator

### 6.4 `GET /missions/:id` · robots[] เพิ่ม `goal_elapsed_s`

```json
"robots": [
  { "mission_id": 57, "robot_ns": "mbot1", "display_name": "MBOT1", "color": "#FF6B1A",
    "reached_goal_at": "2026-12-13T08:01:25.100Z", "distance_m": 6.42, "goal_elapsed_s": 85.1 },
  { "mission_id": 57, "robot_ns": "mbot2", "display_name": "MBOT2", "color": "#1B9BD1",
    "reached_goal_at": null, "distance_m": 4.1, "goal_elapsed_s": null }
]
```
- `goal_elapsed_s` = `elapsedSeconds(mission.started_at, reached_goal_at)` คำนวณตอนอ่าน · null = ไม่ถึงเป้าหมาย · ใช้ได้กับภารกิจเก่าด้วย
- `duration_s` ของภารกิจที่บันทึกหลังรอบนี้ = เวลาจนหุ่นถึงครบ (ถ้าถึงครบ) ไม่งั้น = จนกดจบ (ดู data-model)
- `GET /missions` (รายการ) ไม่เปลี่ยน

### 6.5 endpoint เดิมที่ใช้ต่อ (ไม่เปลี่ยน contract)
- `POST /sim/reset` (ผลค้างใช้ `{ save, map_name }`, ไม่มีผลค้างใช้ `{ save: false }`) · `POST /sim/stop` · WebSocket ไม่มีชนิดข้อความใหม่ · `snapshot.mission` มีฟิลด์ตาม 6.3

### 6.6 ROS
ไม่มี topic/service ใหม่ · อ่าน `/maze_team/state` เดิม: `robots[ns].state` (string, `GOAL_REACHED` = ถึงเป้าหมาย), `robots[ns].x/y` (ม., frame world) · บริการเดียวที่เรียกยังคือ `/maze_sim/reset` (`std_srvs/srv/Trigger`, request `{}`) ผ่าน `POST /sim/reset`

## 7. ข้อมูล

- **ไม่มีตาราง คอลัมน์ index หรือ migration ใหม่** · ไม่แก้ `backend/src/db/schema.sql`, additions ใน `db/index.js` และไม่มี `backend/migrations/postgres/NNN_*.sql` ใหม่
- เปลี่ยนความหมาย `missions.duration_s` (เฉพาะแถวใหม่): ถึงครบ → วินาทีจาก `started_at` ถึงหุ่นตัวสุดท้ายถึง · ไม่ครบ → ถึง `ended_at` (เดิม) · แถวเก่าไม่แก้ · `ended_at` ยังเป็นเวลากดจบจริง
- เวลารายตัว: คำนวณจาก `mission_robots.reached_goal_at` (มีอยู่แล้ว เขียนโดย `saveMission`) ลบ `missions.started_at` · ใครอ่าน: `GET /missions/:id`
- `env.end_reason` ค่าใหม่ `"finished"` = บันทึก/ทิ้งตอนหุ่นถึงครบโดยซิมยังเปิด (ป้าย "หุ่นถึงเป้าหมายครบ") · ค่าเดิม `stopped` / `crashed` / `reset`
- ค่าสวิตช์ผัง: `localStorage['mbot2.mapLayout'] = '1' | '0'` ในเบราว์เซอร์ (ค่าตั้งการแสดงผล ไม่ใช่ข้อมูลส่วนตัว ไม่ส่ง server)

## 8. โครงไฟล์

### backend
| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `src/sim/worldLayout.js` (ใหม่) | sim (อ่านไฟล์) | `parseWorldLayout(sdfText)` (pure) · `createWorldLayoutReader({ dir, maxBytes = 2*1024*1024, maxShapes = 10000 })` → `read(world)` พร้อม cache · โยน `HttpError(422,'WORLD_UNREADABLE')` |
| `src/sim/routes.js` | route | `GET /sim/worlds/:world/layout` (ตรวจชื่อกับ `listWorlds()` ก่อนอ่าน) |
| `src/missions/saver.js`, `src/missions/routes.js` | service / route | save/discard รับรอบที่ถึงครบ ตามข้อ 5 |
| `src/missions/recorder.js` | service | `finishedMs`, `finished_at`, `goal_elapsed_s`, `duration_s` ใหม่, `canClose()`, `closeIfFinished()`, export `elapsedSeconds` |
| `src/missions/repo.js` | repo | `getMission` เติม `goal_elapsed_s` ใน robots |
| `src/app.js` | composition | สร้าง reader จาก `worldDirs(wsPath).installed` (รับ `worldLayout` ฉีดได้สำหรับเทส) ส่งให้ `createSimRouter` |

### frontend
| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `src/features/console/WorldLayout.jsx` (ใหม่) | features | `LayoutShapes({ layout, x, y, scale, faint })` (กลุ่ม SVG) · `WorldPreview({ world, trial })` (การ์ดตัวอย่าง + สถานะ) · `layoutPoints(layout)` |
| `src/features/console/useWorldLayout.js` (ใหม่) | features | `useWorldLayout(world, enabled)` (useAsync, key = world) · `useLayoutToggle()` → `[on, setOn]` อ่าน/เขียน `localStorage['mbot2.mapLayout']` ครอบ try/catch |
| `src/features/console/MazeMap.jsx` | features | prop ใหม่ `layout` (object \| null): projection รวมจุดของผัง · วาด `LayoutShapes faint` ใต้เส้นหุ่น · ผังอย่างเดียว (ยังไม่มีเส้นหุ่น) ก็วาดได้ |
| `src/features/console/RobotPicker.jsx` | features | robots item เพิ่ม `goal_s` (number\|null) และ prop `phase` · แสดงเวลา/สถานะตามข้อ 9 · การ์ดทุกตัวแสดง "ถึงเป้าหมาย X/N ตัว" |
| `src/features/console/ResetDialog.jsx` | features | prop ใหม่ `intent` (`reset`\|`end`) และ `phase` (`recording`\|`ended`\|`idle`) ตามตารางป๊อปอัปข้อ 9 |
| `src/features/console/headState.js` (ใหม่) | features | `headState(sim, mission)` และ `headButtons(state)` (pure) ตามตารางข้อ 5 |
| `src/pages/console/Connect.jsx` | pages | วาง `WorldPreview` ใต้ช่องเลือกสนาม (ไม่ใช่ guest) |
| `src/pages/console/Control.jsx` | pages | ปุ่ม 4 ปุ่มตามตารางข้อ 5 · ป๊อปอัปข้อ 9 · Gate "ซิมปิดแล้ว" · นาฬิกาหยุด · สวิตช์ผัง · ส่ง `goal_s` ให้การ์ด |
| `src/pages/console/MissionDetail.jsx` | pages | เวลารายตัวในการ์ด "หุ่นแต่ละตัว" · สวิตช์ผังในแท็บแผนที่ · Stat "เวลา" → "เวลารวม" |
| `src/lib/format.js` | lib | `goalTimeLabel(seconds)` → `"ถึงใน 01:25"` หรือ null · `END_REASON.finished = 'หุ่นถึงเป้าหมายครบ'` |

## 9. สถานะของหน้าจอ

### หน้าเชื่อมหุ่น: `WorldPreview`
| สถานะ | แสดง |
|---|---|
| กำลังโหลด | `Skeleton` สูง 220 |
| ปกติ | หัว "ตัวอย่างผังสนาม" · SVG มุมบน (ทิศเหนือขึ้น, เส้นดำ `--ink`, กำแพง `--ink` จาง, จุดเริ่ม `--blue`, เป้าหมาย `--red`) · ป้าย "จุดเริ่ม" / "เป้าหมาย" · ใต้ภาพ "ขนาดราว 3.5 × 2.4 ม." (จาก bounds ปัดทศนิยม 1) |
| ว่าง (`bounds: null`) | ข้อความ muted "สนามนี้ไม่มีผังที่แสดงได้ · ยังรันซิมได้ตามปกติ" |
| ผิดพลาด (404/422/เครือข่าย) | `Notice` เหลือง "ดูตัวอย่างผังไม่ได้ · ยังรันซิมได้ตามปกติ" + ปุ่ม "ลองใหม่" |
| guest | ไม่เรียก API · ข้อความ muted "เข้าสู่ระบบเพื่อดูผังสนามจริง" |
| 360px | ภาพกว้างเต็มการ์ด สูงไม่เกิน 260px |
- เปลี่ยนสนาม = โหลดใหม่ (key = ชื่อสนาม) · กดรันได้ระหว่างโหลดหรือผิดพลาด

### หน้าควบคุม
- หัวภารกิจตามตารางข้อ 5
- `finished` → `Notice` เขียว "หุ่นถึงเป้าหมายครบทุกตัวแล้ว หยุดเวลาที่ 02:13 · กด บันทึก หรือ ทิ้งผล ได้เลย ซิมยังเปิดอยู่" (เวลาจาก `fmtDuration`)
- `handled` → ข้อความ muted ใต้ปุ่ม "ซิมยังเปิดอยู่ · กด รีเซ็ตซิม เพื่อเล่นรอบใหม่ หรือ จบภารกิจ เพื่อปิดซิม"
- ปุ่มจาง บันทึก/ทิ้งผล ในสถานะ `running` มี `title` "กดได้เมื่อหุ่นถึงเป้าหมายครบ หรือหลังจบภารกิจ"
- `closed`: `Gate` icon `check` title "ซิมปิดแล้ว" · เนื้อหา "บันทึกภารกิจ #57 แล้ว" หรือ "ทิ้งผลรอบนี้แล้ว" · ปุ่ม "ดูผลภารกิจ" (`/console/missions/57`, เฉพาะบันทึก) และ "รันซิมอีกครั้ง" (`/console/connect`)

**ป๊อปอัป** (ใช้ `Modal`/`ConfirmModal` เดิม · ระหว่างส่งคำขอปุ่มทั้งหมดจาง และ Escape/คลิกนอกกล่องไม่ปิด · error → toast `err` กล่องยังเปิด)

| id | เปิดจาก | title | ข้อความ | ปุ่ม (ซ้าย → ขวา) | ทำอะไร |
|---|---|---|---|---|---|
| P1 | จบภารกิจ (ไม่มีผลค้างที่ถึงครบ) | "จบภารกิจนี้?" (`ConfirmModal` เดิม) | `running`/`preparing`/`resetting`: "ปิดซิมและหุ่นทุกตัว แผนที่และ log ที่ได้จนถึงตอนนี้จะเก็บไว้ให้บันทึก" (เดิม) · `handled`: "ปิดซิมและหุ่นทุกตัว" | `ยกเลิก` · `จบภารกิจ` (danger) | `POST /sim/stop` (เดิม) |
| P2 | จบภารกิจ ใน `finished` | "จบภารกิจนี้?" | "ผลรอบที่ N ยังไม่ได้บันทึก · เลือกก่อนปิดซิม" + ช่องชื่อแผนที่ | `ยกเลิก` · `ทิ้งผลแล้วจบ` (ghostDanger) · `บันทึกแล้วจบ` (primary) | save\|discard → `POST /sim/stop` → `closed` · save/discard ล้ม = ไม่ปิดซิม |
| P3 | บันทึก | "บันทึกภารกิจ" (`Modal` เดิม) | "ผล: … · ใช้เวลา …" + ช่องชื่อแผนที่ (เดิม) | `ยกเลิก` · `บันทึก` (primary) | `POST /mission/save` · ซิมยังวิ่ง → อยู่หน้าเดิม toast "บันทึกภารกิจ #57 แล้ว · กด รีเซ็ตซิม เพื่อเริ่มรอบใหม่" · หน้าซิมจบ → ไปหน้ารายละเอียด (เดิม) |
| P4 | ทิ้งผล | "ทิ้งผลภารกิจนี้?" (`ConfirmModal` เดิม) | "แผนที่และ log ของรอบนี้จะหายไป กู้คืนไม่ได้" (เดิม) | `ยกเลิก` · `ทิ้งผล` | `POST /mission/discard` · toast "ทิ้งผลแล้ว" · อยู่หน้าเดิม |
| P5 | รีเซ็ตซิม ตอนผลค้าง | "รีเซ็ตซิม?" (`ResetDialog` เดิม) | `recording`: ข้อความเดิม · `ended`: "หุ่นทุกตัวจะกลับจุดเริ่มแล้วเริ่มรอบใหม่ โดยไม่ปิด Gazebo · ผลรอบที่ N ยังไม่ได้บันทึก" | `ยกเลิก` · `ไม่บันทึก รีเซ็ตเลย` · `บันทึกแล้วรีเซ็ต` (เดิม) | `POST /sim/reset { save, map_name }` |
| P6 | รีเซ็ตซิม ใน `handled` | "เริ่มรอบใหม่?" | "หุ่นทุกตัวจะกลับจุดเริ่มแล้วเริ่มเดินใหม่ โดยไม่ปิด Gazebo" | `ยกเลิก` · `รีเซ็ตซิม` (primary) | `POST /sim/reset { save: false }` |

- `ResetDialog` รับ `intent="end"` สำหรับ P2 (ปุ่ม "ทิ้งผลแล้วจบ"/"บันทึกแล้วจบ") และ `intent="reset"` สำหรับ P5/P6 (`phase="idle"` = P6)
- ปุ่ม "รีเซ็ต" เดิมเปลี่ยนชื่อเป็น "รีเซ็ตซิม"
- การ์ดหุ่น (`RobotPicker`), บรรทัดใต้ pill:
  - ถึงแล้ว → ข้อความเขียว `ถึงใน 01:25`
  - ยังไม่ถึง, mission `recording` → muted "ยังไม่ถึง"
  - ยังไม่ถึง, mission `ended` → muted "ไม่ถึงเป้าหมาย"
  - mission `idle` → ไม่แสดงบรรทัดนี้
  - การ์ด "ทุกตัว": เพิ่ม "ถึงเป้าหมาย 1/2 ตัว" เมื่อ mission ไม่ใช่ idle
- สวิตช์ผัง (`Toggle` + ข้อความ "แสดงผังเขาวงกตจริง") ที่หัวการ์ดแผนที่:
  - ค่าเริ่มต้นปิด · จำค่าใน `localStorage` (ใช้ค่าเดียวกันทั้งหน้าควบคุมและหน้าประวัติ)
  - เปิด + โหลดอยู่ → แผนที่เดิม + ข้อความเล็ก "กำลังโหลดผัง…"
  - เปิด + ผิดพลาด → แผนที่เดิม + muted "โหลดผังไม่ได้" (ไม่ toast ซ้ำทุก tick)
  - ไม่มีสิทธิ์ `console.use`, guest หรือข้อมูลตัวอย่าง (`sample`) → ซ่อนสวิตช์
  - ซิมกำลัง `resetting` → ผังยังแสดง (แผนที่หุ่นว่างแต่เห็นผัง)
- ROS/WS ไม่เชื่อม: banner เดิมของ ConsoleLayout · ผังที่โหลดแล้วยังแสดง

### หน้ารายละเอียดภารกิจ
- การ์ด "หุ่นแต่ละตัว": ถึง → Pill เขียว "ถึงเป้าหมาย" + `ถึงใน 01:25` · ไม่ถึง → Pill เทา "ไม่ถึงเป้าหมาย" (แทน "ไม่ถึง")
- Stat "เวลา" → "เวลารวม" (ค่าเดิม `duration_s`)
- แท็บแผนที่: สวิตช์ผังเหมือนหน้าควบคุม ใช้ `m.world` · ผิดพลาด/404 → muted "ไม่มีผังของสนามนี้ในเครื่องนี้แล้ว" · เปิดอยู่ → muted "ผังมาจากไฟล์สนามปัจจุบัน ถ้าสนามถูกแก้หลังรอบนี้ ผังอาจไม่ตรง"

ทุกสี ระยะ ฟอนต์ ใช้ tokens และ component เดิม (`Toggle`, `Notice`, `Pill`, `Skeleton`, `Modal`, `ConfirmModal`)

## 10. ความปลอดภัย

- **สิทธิ์ (server):** `GET /sim/worlds/:world/layout` = `console.use` (เท่ากับ `/sim/worlds`) · `/mission/save`, `/mission/discard` สิทธิ์และกฎเจ้าของเดิม · guest ได้ 403 `TRIAL_NOT_ALLOWED` จาก `requirePerm`
- **path:** ชื่อสนามต้องอยู่ใน `listWorlds(wsPath)` (ซึ่งกรอง `^[A-Za-z0-9_]+$` แล้ว) **ก่อน** สร้าง path · path = `join(installedDir, world + '.sdf')` เท่านั้น · ไม่รับ path หรือนามสกุลจากผู้ใช้ · อ่านด้วย `readFile` ไม่ใช้ shell
- **ขนาด:** `stat` ก่อนอ่าน > 2 MB → 422 · รูปเกิน 10,000 → 422 · parser เป็นลูปเชิงเส้น ไม่ใช้ regex ซ้อนที่ backtrack หนัก
- **กฎหุ่น:** ไม่มี ROS call ใหม่ ไม่ publish ไม่ spawn · save/discard แตะแค่ recorder · รีเซ็ตยังผ่าน `POST /sim/reset` → `/maze_sim/reset` Trigger `{}` เดิม ไม่มีค่าจากผู้ใช้เข้า ROS
- **audit:** ไม่มี action ใหม่ (`mission.save` เดิม) · GET layout ไม่ audit (อ่านอย่างเดียว)
- **rate limit:** ไม่เพิ่ม · ต้องล็อกอิน, layout มี cache, save มี lock `SAVING` เดิม
- **XSS:** ชื่อสนามและตัวเลขแสดงผ่าน React · ไม่ส่งข้อความใดจากไฟล์ `.sdf` ไปหน้าเว็บ (มีแค่ตัวเลข)

## 11. เกณฑ์ว่าเสร็จ

### backend (`cd backend && npm test` · baseline 486 tests / 485 pass / 1 skip)
1. `parseWorldLayout`: fixture ที่มีเส้นดำ, กำแพงสูง 0.1, แผ่นแดง, แผ่นฟ้า, พื้นขาว, `<plane>`, `<collision>` → ได้ lines 1, walls 1, goals 1, starts 1 · ไม่มีพื้น · model pose `1 2 0 0 0 1.5708` + visual pose `1 0 …` → จุดกลาง ≈ (1, 3), yaw ≈ 1.571 · roll 0.5 → ข้าม · กำแพงสีฟ้าสูง 0.15 → walls (ไม่ใช่ starts) · comment ที่มี `<visual>` ข้างใน ไม่นับ · bounds ครอบมุมหลังหมุน · ไม่มีรูป → `bounds: null`
2. API layout: ไม่ล็อกอิน 401 · guest 403 `TRIAL_NOT_ALLOWED` · ชื่อไม่อยู่ในรายการ / `..%2Fx` / `Map1.sdf` → 404 · ไฟล์ > 2 MB → 422 `WORLD_UNREADABLE` · ปกติ 200 ตาม shape · เรียกซ้ำไฟล์เดิมไม่ parse ใหม่ (cache) · แก้ไฟล์ (mtime เปลี่ยน) → ได้ค่าใหม่
3. recorder: robotCount 2 · mbot1 ถึง t=85.1s → `goal_elapsed_s.mbot1 === 85.1`, `finished_at === null` · mbot2 ถึง t=133.4s → `finished_at` = เวลานั้น · `end()` ที่ t=220s → `summary().duration_s === 133`, `ended_at` = t220 · ไม่ครบ → `duration_s` = จนจบ · `discard()` ล้าง `finished_at`
4. `elapsedSeconds`: ค่าปกติ, null, ค่า parse ไม่ได้ → null, ติดลบ → 0
5. save/discard ระหว่างซิมวิ่ง: recording ยังไม่ถึงครบ → save 409 `NOT_ENDED`, discard 409 `RUNNING` · ถึงครบ → save 201, ภารกิจมี `env.end_reason === 'finished'` และ `duration_s` = ถึงตัวสุดท้าย, `GET /sim/state` ยัง `running`, mission `idle` · discard 204 ไม่มีภารกิจใหม่ · save ด้วย `map_name` 61 ตัว → 400 และรอบยัง `recording` (ไม่ถูกปิด) · save รอบของคนอื่น → 403 และรอบยัง `recording`
6. ต่อจากบันทึกตอนถึงครบ: `/sim/reset {save:false}` → รีเซ็ตสำเร็จ `attempt === 2` · `/sim/reset {save:true}` → 409 `NOTHING_TO_SAVE` · `/sim/stop` → idle ไม่มีภารกิจซ้ำ
7. `GET /missions/:id` robots มี `goal_elapsed_s` (ถึง = ตัวเลข, ไม่ถึง = null) รวมภารกิจที่สร้างก่อนฟีเจอร์
8. guest sweep (`qa-guest-sweep.test.js`) ครอบ route ใหม่ `GET /sim/worlds/:world/layout` · `grep -rn "cmd_vel\|createPublisher\|createClient" backend/src` ไม่มีของใหม่

### frontend (`cd frontend && npm run check` + `npm run test:e2e` · baseline vitest 26 files / 256 tests · ไม่มี lint warning ใหม่)
1. `LayoutShapes`/`WorldPreview`: วาด rect ตามจำนวนรูป · สถานะ loading/empty/error/guest ตามข้อ 9
2. `useLayoutToggle`: ค่าเริ่มต้น false · ตั้งแล้วอ่านกลับได้ · `localStorage` โยน error ไม่ทำให้พัง
3. `MazeMap` มี `layout` → มีกลุ่มผังใต้เส้นหุ่น · ไม่มี → เหมือนเดิม (snapshot เทสเดิมผ่าน)
4. `RobotPicker`: `ถึงใน 01:25` / "ยังไม่ถึง" / "ไม่ถึงเป้าหมาย" / การ์ดรวม "ถึงเป้าหมาย 1/2 ตัว"
5. `ResetDialog`: `intent="end"` ปุ่ม "ทิ้งผลแล้วจบ"/"บันทึกแล้วจบ" ส่ง `{ save, map_name }` · `intent="reset"` ป้ายเดิม · `phase="idle"` title "เริ่มรอบใหม่?" ไม่มีช่องชื่อ
6. `headState` ครบ 8 สถานะ และปุ่มกดได้/จางตรงตารางข้อ 5 ทุกช่อง · ทุกปุ่มเปิดป๊อปอัปก่อนเรียก API (ไม่มีปุ่มไหนเรียก API ตรง) · `finished_at` → นาฬิกาหยุด (fake timer เดิน 5 วินาที ค่าไม่เปลี่ยน) + Notice เขียว · P2 "บันทึกแล้วจบ" → `/mission/save` แล้ว `/sim/stop` ตามลำดับ · save reject → ไม่เรียก `/sim/stop` · หลังสำเร็จเห็น Gate "ซิมปิดแล้ว" · P3 ตอนซิมวิ่ง → ไม่ navigate
7. `goalTimeLabel(85.1) === 'ถึงใน 01:25'` · `goalTimeLabel(null) === null`
8. e2e ใหม่ `e2e/console-run-page.spec.js` (desktop + 360px, mock `/api` และ WS ตามแบบ `console-reset.spec.js`):
   - หน้าเชื่อมหุ่น: เลือกสนาม → เห็นภาพผัง (`role="img"` ชื่อ "ตัวอย่างผังสนาม …")
   - หน้าควบคุม: snapshot ที่ `finished_at` มีค่า → เห็น "ถึงเป้าหมายครบทุกตัว" และ "ถึงใน" บนการ์ด
   - ระหว่าง `running` ปุ่ม บันทึก/ทิ้งผล จาง · snapshot `finished_at` → กด "บันทึก" → ยืนยัน → ส่ง `POST /api/v1/mission/save` → อยู่หน้าเดิม · snapshot `handled` → บันทึก/ทิ้งผลจาง จบภารกิจ/รีเซ็ตซิมกดได้
   - `finished` กด "จบภารกิจ" → ป๊อปอัปมี "บันทึกแล้วจบ"/"ทิ้งผลแล้วจบ" → "ทิ้งผลแล้วจบ" ส่ง `/mission/discard` แล้ว `/sim/stop` → เห็น "ซิมปิดแล้ว"

### QA (ส่ง `model: opus` เพราะมีการอ่านไฟล์ตามชื่อจากผู้ใช้และแตะ flow รีเซ็ตหุ่น)
ตรวจ path traversal ของ layout (ชื่อแปลก, encode, symlink ใน worlds), race บันทึกตอนถึงครบ กับ `/sim/reset`/`/sim/stop`/กดซ้ำ, guest เรียก route ใหม่ไม่ได้, ไม่มี ROS call ใหม่

## 12. ความเสี่ยง

- **ผังไม่ตรงเส้นหุ่นเล็กน้อย**: หุ่นใช้ odom + spawn pose (ไม่ใช่ ground truth) จึงคลาดสะสมได้ระดับเซนติเมตร · ผังวาดจางใต้เส้นหุ่น ผู้ใช้จะเห็นความคลาดนี้ (เป็นข้อมูลที่ดีด้วย)
- **ไฟล์สนามรูปแบบใหม่** (mesh, `<include>`, pose แบบ `relative_to`) จะไม่ขึ้นในผัง → สถานะว่าง ไม่พัง · ถ้าทีมหุ่นเพิ่มสนามแบบนี้ค่อยขยาย parser
- **สนามที่ไฟล์ใน install เก่ากว่าใน src** (ยังไม่ build): ผังจะตรงกับที่ launch เปิดจริง (install) ซึ่งถูกต้องกว่า
- **ประวัติเปิดผังของไฟล์ปัจจุบัน** ไม่ใช่ตอนรัน → มีข้อความเตือนแล้ว
- **Gazebo เปิดค้าง** หลังบันทึก/ทิ้งตอนถึงครบ (ซิมยังเปิด): ข้อความใต้ปุ่มบอกให้กดจบภารกิจ + ปุ่ม "หยุดทุกตัว" เดิม
- **"บันทึก/ทิ้งผลแล้วจบ" เป็น 2 คำขอ** (save|discard → stop): ถ้า stop ล้มหลังบันทึกแล้ว ผลไม่หาย หน้าอยู่ `handled` กดจบภารกิจซ้ำได้

## 13. สิ่งที่ผู้ใช้ตัดสินแล้ว (13 ธ.ค. 2569 · แก้ล่าสุดรอบ 2)

1. ปุ่ม 4 ปุ่ม จบภารกิจ / บันทึก / ทิ้งผล / รีเซ็ตซิม ไม่มีปุ่มปิดซิม ("จบภารกิจ" = ปิดซิม) · ถึงครบแล้วบันทึก/ทิ้งได้โดยซิมยังเปิด · จบภารกิจตอนผลค้างที่ถึงครบ → ป๊อปอัป บันทึกแล้วจบ / ทิ้งผลแล้วจบ · ทุกปุ่มมีป๊อปอัปยืนยัน · รีเซ็ตตอนผลค้างใช้ป๊อปอัปเดิม · หยุดทุกตัวคงเดิม · architect: ตัด `/mission/end` ให้ save/discard รับรอบที่ถึงครบแทน
2. `duration_s` ของภารกิจที่หุ่นถึงครบ = เวลาจนตัวสุดท้ายถึงเป้าหมาย
3. สวิตช์ผัง ค่าเริ่มต้นปิด จำในเบราว์เซอร์ ใช้ในหน้าประวัติด้วย
4. ใช้คำว่า "เป้าหมาย"
