# รีเซ็ตซิมโดยไม่ปิด Gazebo (design)

วันที่ 12 ธ.ค. 2569 · branch `feature/restart-sim` · สถานะ: รอผู้ใช้อนุมัติ
contract กลาง: `docs/api.md` ส่วน "ซิม คอนโซลสด และรีเซ็ตซิม" · `docs/data-model.md` ส่วน `missions.env` · `docs/robot-code-changes.md` ส่วน "รีเซ็ตซิม"

## 1. เป้าหมาย

- ระหว่างซิมรันอยู่ หน้าคอนโซลมีปุ่ม **รีเซ็ต** ที่พาหุ่นทุกตัวกลับจุดเริ่มแล้วเดินใหม่ **โดยไม่ปิด/เปิด Gazebo** (ไม่ใช่ stop + start) ใช้เวลาไม่กี่วินาที
- กดแล้วมีกล่องถาม 3 ทาง: **บันทึกแล้วรีเซ็ต** / **ไม่บันทึก รีเซ็ตเลย** / **ยกเลิก** ใช้โค้ด save/discard เดิมของ recorder
- รอบที่ถูกรีเซ็ตจบด้วย `end_reason = "reset"`
- นับเลข 2 ระดับ เก็บใน `missions.env`:
  - **ทดลองครั้งที่ X** (`env.sim_session`): +1 ทุกครั้งที่เปิดซิมใหม่ด้วย `POST /sim/start` นับแยกต่อผู้ใช้
  - **รอบที่ N** (`env.attempt`): เริ่ม 1 เมื่อเปิดซิม +1 ทุกครั้งที่รีเซ็ตสำเร็จ
  - นับทุกรอบรวมรอบที่ไม่บันทึก เลขในประวัติจึงข้ามได้ (เช่น รอบที่ 1, 3, 4)
- หน้าประวัติและรายละเอียดภารกิจแสดง "ทดลองครั้งที่ X · รอบที่ N"
- สิทธิ์: `console.stop` (เท่ากับปุ่มจบภารกิจ) ตรวจที่ server · เขียน audit `sim.reset`

## 2. ไม่ทำในรอบนี้

- dashboard "จำนวนรอบก่อนสำเร็จ" (ข้อมูลพร้อมแล้วใน env แต่ยังไม่ทำหน้า)
- รีเซ็ตหุ่นจริง (บริการรีเซ็ตมีเฉพาะใน launch ของซิม · หุ่นจริงต้องยกกลับเอง)
- เลือกจุดเริ่มใหม่หรือเปลี่ยนจำนวนหุ่น/สนามตอนรีเซ็ต (อยากเปลี่ยน = จบภารกิจแล้วรันใหม่)
- รีเซ็ตอัตโนมัติเมื่อหุ่นถึงเป้าหมาย
- ตาราง/คอลัมน์ใหม่ (ใช้ `missions.env` ที่มีอยู่)
- แก้โค้ดหุ่นใน `~/ros2_ws` โดย agent ของเว็บ (ทีมหุ่นทำตาม `docs/robot-code-changes.md`)

## 3. Approaches

ปัญหาหลัก: ทุกอย่างที่ต้อง "ล้าง" อยู่ในหน่วยความจำของโหนดหุ่น (`maze_solver` มี state ราว 150 ฟิลด์, `team_coordinator` ถือ `TeamLedger`) ส่วนตำแหน่งหุ่นอยู่ใน Gazebo และ backend ห้าม publish คำสั่งมอเตอร์

### A. backend สั่งทุกขั้นเอง: แยก launch เป็น 2 ก้อน + `ign service` (ไม่เลือก)
- launch ซิม (`two_mbot2.launch.py start_controllers:=false`) ค้างไว้ · launch ทีม (coordinator + solver) แยกอีกก้อน
- รีเซ็ต = kill ก้อนทีม → `ign service /world/<gz>/set_pose` ทีละหุ่น → spawn ก้อนทีมใหม่
- ข้อดี: state สะอาดแน่นอนเพราะ process ใหม่ · แก้โค้ดหุ่นน้อย (เพิ่ม launch ไฟล์เดียว)
- ข้อเสีย:
  - ต้องรื้อ flow `/sim/start` ที่ใช้งานได้แล้วเป็น 2 process group
  - backend ต้องรู้จุดเกิดของทุกสนาม = ก๊อปตาราง `world_profiles.py` มาไว้ใน JS (สองที่ต้องตรงกัน)
  - ถ้า solver ถูก SIGKILL จะไม่ได้ส่ง Twist ศูนย์ Gazebo DiffDrive ใช้คำสั่งล่าสุดต่อ หุ่นที่รอปล่อยทีหลังจะไหลออกเอง
  - spawn `ign`/`ros2` CLI ทุกครั้ง ใช้เวลา 1–2 วินาทีต่อคำสั่ง

### B. โค้ดหุ่นมีบริการรีเซ็ต backend เรียกผ่าน rclnodejs (**เลือก**)
- โหนดใหม่ `sim_reset` (อยู่ใน launch ของซิมเท่านั้น) ให้บริการ `/maze_sim/reset` ชนิด `std_srvs/srv/Trigger`
- โหนดนี้สั่งหุ่นหยุดและล้าง state ผ่าน topic `/maze_team/reset` → ย้ายหุ่นกลับจุดเกิดผ่าน service `/world/<gz>/set_pose` (bridge ด้วย `ros_gz_bridge`) → ปล่อยหุ่นทีละตัวเหมือนตอนเปิดซิม
- coordinator สร้าง `TeamLedger` ใหม่ + `run_id` ใหม่ · backend รู้ว่าเสร็จเมื่อเห็น `/maze_team/state` ที่ `run_id` เปลี่ยน
- ข้อดี:
  - backend เรียกบริการชื่อตายตัว 1 ตัว request ว่าง → **ไม่มีค่าจากผู้ใช้ไปถึง ROS เลย** · ไม่ spawn process ใหม่ · ไม่ publish อะไร
  - ตารางจุดเกิดอยู่ที่เดียว (launch ของโค้ดหุ่น) · หุ่นหยุดด้วยโค้ดหุ่นเอง จึงไม่มีปัญหาคำสั่งค้าง
  - เร็ว (ไม่มี process เริ่มใหม่) · เทส backend ฉีดของปลอมได้ทั้งหมด
- ข้อเสีย: ทีมหุ่นต้อง refactor `maze_solver` ให้ล้าง state ได้ (`_init_run_state()`) ถ้าลืมฟิลด์ไหนจะมี state ค้างข้ามรอบ → ต้องมีเทสฝั่งหุ่นเทียบ "หลังรีเซ็ต = โหนดใหม่"

### C. Gazebo world reset (`WorldControl { reset: { all: true } }`) (ไม่เลือก)
- ข้อเสีย:
  - ย้อน `/clock` กลับ 0 ทำให้โหนดที่ใช้ `use_sim_time` เจอเวลาถอยหลัง (TF buffer ล้าง, timer ค้าง)
  - Fortress (ign-gazebo 6.18 ที่ติดตั้งอยู่) ไม่รับประกันว่าจะคืนโมเดลที่ spawn ทีหลังและ state ของ DiffDrive
  - ยังต้องล้าง state ในโหนดหุ่นอยู่ดี

**เหตุผลที่เลือก B:** ปลอดภัยที่สุดตามกฎหุ่น (backend ไม่ publish ไม่ spawn ไม่ส่งค่าใดๆ) · ไม่แตะ flow start/stop เดิม · ไม่มีข้อมูลซ้ำสองที่ · ตรวจแล้วว่าเครื่องมีของครบโดยไม่ต้องเพิ่ม dependency:
- `std_srvs` และ `ros_gz_interfaces` อยู่ใน `rclnodejs/generated`
- rclnodejs 2.2.0 มี `createClient`, `isServiceServerAvailable()` และ `sendRequestAsync(req, { timeout })`
- `ros_gz_bridge` 0.244.26 bridge `ros_gz_interfaces/srv/SetEntityPose` ได้
- ทุกโลกโหลด `user-commands-system` ซึ่งให้บริการ `/world/<gz>/set_pose`

## 4. ลำดับการทำงาน

```
ผู้ใช้กด "รีเซ็ต" → กล่องถาม → POST /sim/reset { save, map_name? }
  backend (ตอบ request):
    1 ตรวจ: สิทธิ์ · body · runner = running · ไม่ได้กำลังบันทึก · บริการรีเซ็ตพร้อม · team state มี run_id
    2 runner → resetting (กันกดซ้ำ, start, save ซ้อน)
    3 recorder.end('reset')
    4 save=true → บันทึกด้วย flow เดิม (audit mission.save) | save=false → discard
      บันทึกล้ม → runner กลับ running, recorder ค้างที่ ended (บันทึกซ้ำ/ทิ้งได้ด้วยปุ่มเดิม) → ตอบ error
      ซิมถูกหยุดระหว่างบันทึก → ตอบ 202 พร้อม saved_mission_id ไม่เรียก ROS
    5 store.beginReset(run_id เดิม): ล้างแผนที่/log/เส้นทาง และทิ้ง team state ที่ยังเป็น run_id เดิม
    6 audit sim.reset → ตอบ 202
  backend (เบื้องหลัง):
    7 เรียก /maze_sim/reset (timeout 10 วินาที)
    8 รอทั้ง (ก) response success=true และ (ข) team state ที่ run_id ≠ เดิม (ภายใน 10 วินาทีหลัง ก)
       ครบ → runner.attempt+1 → running → recorder.begin รอบใหม่
       ล้ม/หมดเวลา → runner กลับ running + error RESET_FAILED · recorder ว่าง (ไม่บันทึกรอบครึ่งๆ กลางๆ) · attempt ไม่เพิ่ม
  โค้ดหุ่น (sim_reset):
    stop → solver หยุดและล้าง state, coordinator ledger + run_id ใหม่ → set_pose ทุกตัว → go (ปล่อยทีละตัวตาม release_delay_s)
```

## 5. State machine

### runner (`sim/runner.js`)

| จาก | เหตุการณ์ | ไป | ผลข้างเคียง |
|---|---|---|---|
| `running` | `enterResetting()` | `resetting` | `reset_started_at = now` · attempt ยังเท่าเดิม |
| `resetting` | `finishReset()` | `running` | attempt+1 · ล้าง error ที่เป็น `RESET_FAILED` · emit `state` + `running` |
| `resetting` | `cancelReset()` (บันทึกล้มก่อนเรียก ROS) | `running` | ไม่ emit `running` · attempt เท่าเดิม |
| `resetting` | `failReset(message)` | `running` | `error = { code: 'RESET_FAILED', message }` · ไม่ emit `running` · attempt เท่าเดิม |
| `resetting` | `stop()` | `stopping` → `idle` | เหมือนเดิม: emit `ended { reason: 'stopped' }` (recorder ว่างอยู่จึงไม่มีอะไรเกิด) |
| `resetting` | launch ตายเอง | `idle` | เหมือนเดิม: `LAUNCH_EXITED`, `ended { reason: 'crashed' }` |
| ไม่ใช่ `running` | `enterResetting()` | – | `resetting` → 409 `BUSY` · อื่นๆ → 409 `NOT_RUNNING` |

- `start()` ตั้ง `attempt = 1` และ `sim_session` จาก options (service ใส่ให้ ไม่รับจาก body)
- ระวังชื่อ: runner มีเมธอด `reset()` (ล้างฟิลด์ภายใน) อยู่แล้ว ห้ามใช้ชื่อนี้กับการรีเซ็ตซิม
- `markLinked()` ทำงานเฉพาะ `launching` เหมือนเดิม

### recorder (`missions/recorder.js`)
ไม่เพิ่ม phase · ระหว่าง `resetting` recorder เป็น `idle` (หรือ `ended` ถ้าบันทึกล้ม) · รอบใหม่เริ่มด้วย `begin()` เดิมผ่าน event `running` ของ runner

### telemetry store (`modules/telemetry/store.js`)
- `beginReset(oldRunId)`: ทำเหมือน `resetRun()` แล้วตั้ง `ignoreRunId = oldRunId`
- ระหว่าง `ignoreRunId !== null`: `ingest('/maze_team/state')` ที่ `run_id` ไม่ใช่ string ไม่ว่าง หรือ `=== ignoreRunId` → ทิ้งเงียบๆ (ไม่อัปเดต ไม่ emit) · state ที่ไม่มี run_id จึงไม่มีวันถูกนับเป็นรอบใหม่
- `endReset()`: `ignoreRunId = null`
- `resetRun()` ล้าง `ignoreRunId` ด้วย

### ConsoleService (`console/service.js`)
- ถือ `pendingReset = { oldRunId, callOk, sawNewRun, timer } | null`
- `team` event ระหว่าง pending → `sawNewRun = true` (store กรอง run เก่าแล้ว)
- ครบสองอย่าง → `store.endReset()` → `runner.finishReset()`
- runner ออกจาก `resetting` ด้วยเหตุอื่น (stop/crash) → ล้าง pending + timer + `store.endReset()` · callback ที่มาช้าต้องเช็กว่า pending ยังเป็นตัวเดิมก่อนทำอะไร
- timeout ฉีดได้: `resetTimeouts = { callMs: 10000, linkMs: 10000 }`

### กรณีพิเศษ

| กรณี | ผล |
|---|---|
| กดรีเซ็ตซ้ำระหว่าง `resetting` | 409 `BUSY` |
| กดจบภารกิจ/หยุดทุกตัวระหว่าง `resetting` | หยุดได้ทันที · ไม่มีรอบให้บันทึก |
| `/sim/start` ระหว่าง `resetting` | 409 `BUSY` (เดิม) |
| `/mission/save` ระหว่าง `resetting` | 409 `NOT_ENDED` (เดิม) |
| โค้ดหุ่นยังไม่มีบริการ / ROS ไม่เชื่อม / state ไม่มี `run_id` | 503 `RESET_UNAVAILABLE` ก่อนแตะอะไร |
| response `success=false` | `RESET_FAILED` พร้อมข้อความจากหุ่น (ตัดที่ 200 ตัว) |

## 6. API contract

รายละเอียดเต็มอยู่ใน `docs/api.md` ส่วน "ซิม คอนโซลสด และรีเซ็ตซิม" สรุปที่นี่:

| method | path | perm | ใหม่/เปลี่ยน |
|---|---|---|---|
| POST | `/api/v1/sim/reset` | `console.stop` (+ `console.use` และเป็นเจ้าของรอบหรือมี `data.view` เมื่อ `save: true`) | ใหม่ |
| GET | `/api/v1/sim/state` | `console.view` | เพิ่มฟิลด์ `sim_session`, `attempt`, `reset_started_at`, `reset_available` · state ใหม่ `resetting` |
| GET | `/api/v1/mission/current` | `console.view` | เพิ่ม `sim_session`, `attempt` |
| WS | `/ws/telemetry` `snapshot` | `console.view` | `sim` และ `mission` เพิ่มฟิลด์เดียวกัน · **ไม่มีชนิดข้อความใหม่** |
| GET | `/api/v1/missions` | `history.own` | แต่ละ item เพิ่ม `sim_session`, `attempt` (null สำหรับภารกิจเก่า) |
| GET | `/api/v1/missions/:id` | เจ้าของ หรือ `data.view` | `env` อาจมี `sim_session`, `attempt`, `end_reason: "reset"` |

## 7. ROS contract (ดู `docs/robot-code-changes.md` ส่วน "รีเซ็ตซิม")

| ชื่อ | ชนิด | ทิศ | หมายเหตุ |
|---|---|---|---|
| `/maze_sim/reset` | `std_srvs/srv/Trigger` | backend → `sim_reset` | request ว่าง · response `{ success: bool, message: string }` · ชื่อเป็นค่าคงที่ใน `backend/src/sim/reset.js` |
| `/maze_team/reset` | `std_msgs/msg/String` (JSON) | `sim_reset` → coordinator, solver | backend **ไม่** publish/subscribe |
| `/world/<gz_name>/set_pose` | `ros_gz_interfaces/srv/SetEntityPose` | `sim_reset` → Gazebo (ผ่าน bridge) | backend ไม่เรียก |
| `/maze_team/state` | `std_msgs/msg/String` (JSON) | เดิม | backend ใช้ `run_id` (string) ตัดสินว่ารีเซ็ตเสร็จ |

## 8. ข้อมูล

- **ไม่มีตาราง คอลัมน์ หรือ index ใหม่** · `missions.env` เก็บเป็น TEXT JSON ทั้ง SQLite (`backend/src/db/schema.sql`) และ Postgres (`001_mbot2_schema.sql`)
  - **ไม่ต้องแก้** `schema.sql` / additions ใน `db/index.js`
  - **ไม่ต้องมี** migration Postgres ใหม่
- `env` เพิ่มคีย์:
  - `sim_session` (int ≥ 1)
  - `attempt` (int ≥ 1)
  - `end_reason` มีค่าใหม่ `"reset"`
  - ภารกิจเก่าไม่มี 2 คีย์แรก → API ส่ง `null`
- ใครเขียน: `MissionRecorder.summary()` ตอนบันทึก · ใครอ่าน: `GET /missions` (ดึงจาก env ใน JS ไม่ใช้ JSON SQL เพื่อให้ใช้ได้ทั้งสองฐาน), `GET /missions/:id`, dashboard ในอนาคต
- **เลข "ทดลองครั้งที่" ต่อผู้ใช้:** `max(ค่าล่าสุดในหน่วยความจำของผู้ใช้นั้น, sim_session ของภารกิจล่าสุดที่ผู้ใช้บันทึก) + 1`
  - ภารกิจล่าสุด = `ORDER BY id DESC LIMIT 1` **รวมแถวที่ลบแล้ว (soft delete)**
  - ตัวนับในหน่วยความจำคือ `Map<userId, number>` ใน ConsoleService
  - ผล: ใน backend รอบเดียวกันเลขข้ามได้ตามที่ผู้ใช้ต้องการ · หลัง backend รีสตาร์ต อาจใช้เลขของครั้งที่ไม่ได้บันทึกซ้ำได้ แต่**ในประวัติไม่มีเลขซ้ำ** เพราะบันทึกได้เฉพาะรอบปัจจุบัน ตามลำดับเวลา
  - ใช้คู่ `(user_id, env.sim_session)` จัดกลุ่มรอบของครั้งทดลองเดียวกันได้ (dashboard ภายหลัง)

## 9. โครงไฟล์

### backend

| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `src/sim/runner.js` | sim (process) | state `resetting`, `attempt`, `sim_session`, `reset_started_at`, `enterResetting/finishReset/cancelReset/failReset` |
| `src/sim/reset.js` (ใหม่) | sim | ค่าคงที่ `RESET_SERVICE`, `RESET_SERVICE_TYPE` · `class SimResetClient` (ตัวกลางที่ ros.js มาเสียบ) · `rosResetImpl(client)` · `validateReset(body)` |
| `src/sim/routes.js` | route | `POST /sim/reset` · `GET /sim/state` ใช้ `service.simState()` |
| `src/console/service.js` | service | เลข session, `reset()` orchestration, `simState()` (= runner.state + `reset_available`) |
| `src/missions/saver.js` (ใหม่) | service | `createMissionSaver({ db, recorder })` ย้ายโค้ดบันทึก + lock `saving` + เช็กเจ้าของ + audit `mission.save` ออกจาก routes |
| `src/missions/routes.js` | route | `/mission/save`, `/mission/discard` ใช้ saver (พฤติกรรมเดิมทุกอย่าง) |
| `src/missions/recorder.js` | service | meta `simSession`, `attempt` → `status()` และ `summary().env` |
| `src/missions/repo.js` | repo | `lastSimSession(db, userId)` · `listMissions` เพิ่ม `sim_session`, `attempt` |
| `src/modules/telemetry/store.js` | module | `beginReset`, `endReset` |
| `src/modules/telemetry/ros.js` | module | สร้าง client `/maze_sim/reset` แล้ว `simReset.attach(...)` · ถอดตอน cleanup |
| `src/app.js` | composition | รับ `simReset = new SimResetClient()` · สร้าง saver ตัวเดียวส่งให้ทั้งสอง router · ส่ง `db, saver, simReset, resetTimeouts` ให้ ConsoleService · `app.simReset`, `app.saver` · `SimResetClient.available()` ครอบ try/catch (โยน = false) |
| `src/index.js` | entry | `startRosBridge(app.store, names, { simReset: app.simReset })` |

### frontend

| ไฟล์ | ชั้น | งาน |
|---|---|---|
| `src/lib/telemetry.jsx` | lib | `SIM_ACTIVE` เพิ่ม `resetting` · ล้าง log เมื่อ `running → resetting` |
| `src/lib/format.js` | lib | `trialLabel(sim_session, attempt)` · `END_REASON` |
| `src/features/console/ResetDialog.jsx` (ใหม่) | features | กล่องถาม 3 ทาง |
| `src/pages/console/Control.jsx` | pages | ปุ่มรีเซ็ต, pill, เลขรอบ, notice ผิดพลาด, toast |
| `src/layouts/ConsoleLayout.jsx` | layouts | `LinkStatus` แสดง "กำลังรีเซ็ต" |
| `src/pages/console/MissionDetail.jsx` | pages | เลขรอบ + `end_reason: reset` |
| `src/features/missions/HistoryList.jsx` | features | เลขรอบในบรรทัดรายละเอียด |
| `src/pages/admin/SystemPages.jsx`, `src/pages/admin/Dashboard.jsx` | pages | ป้าย state `resetting` |

## 10. สถานะของหน้าจอ (หน้าควบคุม `/console/control`)

| สถานะ | แสดง |
|---|---|
| ปกติ (`running`) | หัวภารกิจ: `ภารกิจปัจจุบัน · ซิม · <โลก> · ทดลองครั้งที่ X · รอบที่ N` · ปุ่ม **รีเซ็ต** (icon `refresh`, ปุ่มธรรมดา) อยู่ซ้ายของ **จบภารกิจ** |
| ไม่มีสิทธิ์ `console.stop` | ไม่แสดงปุ่มรีเซ็ต |
| ไม่มีสิทธิ์ `console.use` หรือ `mission.phase === 'idle'` | กล่องถามไม่มีปุ่ม "บันทึกแล้วรีเซ็ต" และช่องชื่อแผนที่ |
| `reset_available === false` | ปุ่มรีเซ็ต disabled + ข้อความเล็ก "รีเซ็ตยังใช้ไม่ได้: โค้ดหุ่นยังไม่มีบริการรีเซ็ต" |
| ROS ไม่เชื่อม | ปุ่ม disabled (ครอบด้วย `reset_available` แล้ว) · banner เดิมของ ConsoleLayout |
| กำลังส่งคำขอ | ปุ่มในกล่องถาม `loading`/disabled ทั้งหมด · Escape/คลิกนอกกล่องไม่ปิด |
| `resetting` | pill ฟ้า `↻ กำลังรีเซ็ต` · ซ่อนนาฬิกา · ปุ่มรีเซ็ต disabled · ปุ่มจบภารกิจและหยุดทุกตัวยังกดได้ · แผนที่ว่าง + Notice ฟ้า "กำลังพาหุ่นกลับจุดเริ่ม…" · log ถูกล้าง · LinkStatus `↻ กำลังรีเซ็ต` |
| รีเซ็ตเสร็จ (`resetting → running` และ attempt เปลี่ยน) | toast "รีเซ็ตเสร็จ · เริ่มรอบที่ N" · นาฬิกาเริ่มนับจาก `mission.started_at` ใหม่ |
| `RESET_FAILED` (`sim.state === 'running'` และ `sim.error?.code === 'RESET_FAILED'`) | Notice แดง "รีเซ็ตไม่สำเร็จ: <message> · กดรีเซ็ตอีกครั้ง หรือจบภารกิจแล้วรันใหม่" |
| error จาก POST (409/403/503/500) | toast `err` ด้วย `error.message` · กล่องถามยังเปิดอยู่ |
| สำเร็จ (202) | ปิดกล่อง · toast "กำลังรีเซ็ต หุ่นจะกลับจุดเริ่ม" หรือ "บันทึกรอบที่ N เป็นภารกิจ #id แล้ว · กำลังรีเซ็ต" · **ไม่** พาไปหน้ารายละเอียด |

**กล่องถาม** (`Modal` จาก `ui/`):
- title: "รีเซ็ตซิม?"
- เนื้อหา: "หุ่นทุกตัวจะกลับจุดเริ่มแล้วเริ่มเดินใหม่ โดยไม่ปิด Gazebo · รอบที่ N จะจบลง"
- ช่อง `TextInput` "ตั้งชื่อแผนที่ (ไม่บังคับ)" maxLength 60 (เฉพาะเมื่อบันทึกได้)
- ปุ่มเรียงซ้ายไปขวา: `ยกเลิก` (ธรรมดา) · `ไม่บันทึก รีเซ็ตเลย` (`ghostDanger`) · `บันทึกแล้วรีเซ็ต` (`primary`)
- ที่ 360px ปุ่มขึ้นบรรทัดใหม่ได้ (`.actions` เดิม)
- สี ระยะ และฟอนต์ใช้ component และ tokens เดิมเท่านั้น

**ประวัติ / รายละเอียด:**
- `HistoryList` ต่อท้ายบรรทัด muted: `· ทดลองครั้งที่ X · รอบที่ N` (ไม่แสดงเมื่อ null)
- `MissionDetail` บรรทัดใต้หัว: `<วันเวลา> · ใช้เวลา … · ทดลองครั้งที่ X · รอบที่ N` · KeyValue "จบเพราะ": `reset` → "กดรีเซ็ต", `crashed` → "ซิมหยุดเอง", อื่นๆ → "กดจบภารกิจ"

## 11. ความปลอดภัย

- **สิทธิ์ (server):**
  - `requirePerm('console.stop')`
  - `save: true` ต้องมี `console.use` ด้วย และต้องเป็นคนเริ่มรอบนี้หรือมี `data.view` (กฎเดิมของ `/mission/save` ย้ายเข้า saver ใช้ร่วมกัน) → ไม่ผ่าน 403 `FORBIDDEN` ก่อนแตะ state
- **ตรวจ input:**
  - body ต้องเป็น object
  - `save` ต้องเป็น boolean (บังคับ)
  - `map_name` เป็น `null` หรือ string 1–60 ตัวหลัง trim และตรวจเมื่อ `save: true` เท่านั้น (ถ้า `save: false` จะไม่สนใจ)
  - คีย์อื่นไม่สนใจ · ผิด → 400 `VALIDATION` + `fields`
- **กฎหุ่น:**
  - backend ไม่ publish topic ใดๆ (รวม `/cmd_vel` และ `/maze_team/reset`) และไม่ spawn process ใหม่
  - เรียกได้เฉพาะ service ในรายการตายตัว `RESET_SERVICE = '/maze_sim/reset'` ชนิด `std_srvs/srv/Trigger` ด้วย request `{}`
  - ไม่มีค่าจากผู้ใช้ส่งไปถึง ROS
  - การหยุดและปล่อยหุ่นเป็นงานของโค้ดหุ่น
  - **เสนอเพิ่มกฎ** (ผู้ใช้ต้องยืนยัน ดูข้อ 13): "backend เรียก ROS service ได้เฉพาะรายการใน `sim/reset.js` ไม่มี argument"
- `sim_session` มาจาก service เท่านั้น · `validateStart` ไม่รับคีย์นี้จาก body
- **audit:**
  - `sim.reset` · targetType `sim` · targetId = world
  - summary `รีเซ็ตซิม ทดลองครั้งที่ X จบรอบที่ N (บันทึก #id | ไม่บันทึก)`
  - after `{ save, sim_session, attempt_ended, saved_mission_id }`
  - เขียนเมื่อคำขอผ่าน (ก่อนตอบ 202)
  - ถ้าบันทึก จะมี `mission.save` เพิ่มอีกแถวจาก saver
  - ห้ามใส่ข้อความ/ข้อมูลจาก ROS ใน audit
- **rate limit:** ไม่เพิ่ม · state `resetting` + 409 `BUSY` กันกดถี่แล้ว และต้องล็อกอิน + `console.stop`
- ข้อความ `message` จาก Trigger: ตัดที่ 200 ตัว แสดงเป็น text (React escape) ไม่ log ลง audit
- CSRF/Origin, maintenance gate: ใช้ของเดิมของ `/api/v1`

## 12. เกณฑ์ว่าเสร็จ

### backend (`cd backend && npm test` ผ่านทั้งหมด จาก baseline 235 tests / 234 pass / 1 skip)
1. runner: `enterResetting` จาก `running` เท่านั้น (BUSY/NOT_RUNNING) · `finishReset` attempt+1 และ emit `running` · `failReset` ตั้ง `RESET_FAILED` ไม่ emit `running` · `cancelReset` กลับ running · `stop()` ระหว่าง resetting จบเป็น idle
2. store: ระหว่าง `beginReset(old)` team state ที่ `run_id === old` ถูกทิ้งและไม่ emit · run ใหม่ผ่าน · `endReset`/`resetRun` ปลดตัวกรอง
3. API `POST /sim/reset`:
   - 401 เมื่อไม่ล็อกอิน
   - 409 `NOT_RUNNING` (idle/launching) · 409 `BUSY` (กดซ้ำ)
   - 503 `RESET_UNAVAILABLE` (client ไม่พร้อม หรือ state ไม่มี run_id) โดย state และ recorder ไม่เปลี่ยน
   - 400 (`save` ไม่ใช่ boolean, `map_name` ยาว 61)
   - 403 (save รอบของคนอื่น)
4. flow สำเร็จ save=true:
   - 202 + `saved_mission_id`
   - ภารกิจที่บันทึกมี `env.end_reason === 'reset'`, `env.sim_session === 1`, `env.attempt === 1`
   - หลัง fake Trigger success + team state run ใหม่ → `sim.state === 'running'`, `attempt === 2`, `mission.phase === 'recording'`, `mission.attempt === 2`
   - audit มีทั้ง `sim.reset` และ `mission.save`
5. flow save=false: recorder ถูก discard ไม่มีภารกิจใหม่ในประวัติ · audit `sim.reset` 1 แถว
6. ล้มเหลว: Trigger `success:false` / reject / timeout / ไม่มี run ใหม่ภายใน `linkMs` → `running` + `error.code === 'RESET_FAILED'` · `mission.phase === 'idle'` · attempt ไม่เพิ่ม · กดรีเซ็ตใหม่ได้
7. stop ระหว่าง resetting แล้ว Trigger ตอบช้า → state ยัง `idle` ไม่กลับเป็น running
8. เลข session:
   - start ครั้งแรกของผู้ใช้ = 1 · start ครั้งที่สอง (ไม่บันทึก) = 2
   - backend ใหม่ที่ DB มีภารกิจ `sim_session: 5` (แม้ถูกลบแบบ soft) → start ได้ 6
   - body `sim_session` ใน `/sim/start` ถูกเพิกเฉย
9. `GET /missions` item มี `sim_session`/`attempt` (ภารกิจเก่า = null)
10. เทสเดิมของ `/mission/save` และ `/mission/discard` ผ่านโดยไม่แก้ assertion
11. `grep -rn "cmd_vel\|createPublisher" backend/src` ไม่เจอของใหม่ · `sim/reset.js` เป็นที่เดียวที่มีชื่อ service

### frontend (`cd frontend && npm run check` และ `npm run test:e2e` ผ่าน · ไม่มี lint warning ใหม่)
1. `trialLabel(3, 2) === 'ทดลองครั้งที่ 3 · รอบที่ 2'` · `trialLabel(null, null) === null` · `trialLabel(3, null) === 'ทดลองครั้งที่ 3'`
2. `ResetDialog`:
   - มี 3 ปุ่มตามข้อความ
   - `canSave=false` ไม่มีปุ่มบันทึกและช่องชื่อ
   - กดบันทึกเรียก `onReset({ save: true, map_name })` (ชื่อว่าง → `null`) · กดไม่บันทึกเรียก `onReset({ save: false })`
   - `busy` ทำให้ปุ่มทั้งหมดกดไม่ได้
3. e2e `console-reset.spec.js` (desktop + 360px):
   - snapshot `running` → เห็น "ทดลองครั้งที่ 1 · รอบที่ 1" → กดรีเซ็ต → เห็นกล่อง 3 ปุ่ม → "ไม่บันทึก รีเซ็ตเลย" ส่ง `POST /api/v1/sim/reset` body `{ save: false }`
   - snapshot `resetting` → เห็น "กำลังรีเซ็ต"
   - snapshot `running` attempt 2 → เห็น "รอบที่ 2"
4. `reset_available:false` → ปุ่มรีเซ็ต disabled

### QA (opus เพราะแตะความปลอดภัยของหุ่น)
ตรวจข้อ 11 ทั้งหมด · race stop/reset · ไม่มี user input ใน argv หรือ ROS · audit ไม่มีข้อมูลลับ

## 13. เรื่องที่ผู้ใช้ต้องยืนยัน

1. **ขยายกฎความปลอดภัย:** CLAUDE.md ตอนนี้บอกว่า backend "เริ่มและหยุด launch ที่อยู่ใน whitelist ได้เท่านั้น"
   - แบบ B ให้ backend เรียก ROS service ตายตัว 1 ตัว (ไม่มี argument) ซึ่งทำให้หุ่นถูกปล่อยเดินใหม่ (โค้ดหุ่นเป็นคนสั่งมอเตอร์)
   - **แนะนำ:** อนุญาต และเพิ่มกฎ "เรียก ROS service ได้เฉพาะรายการใน `sim/reset.js`" ลง CLAUDE.md/decisions.md
   - ทางเลือก: แบบ A (ไม่ต้องขยายกฎ แต่รื้อ flow start และต้องก๊อปตารางจุดเกิด)
2. **งานโค้ดหุ่น:** ฟีเจอร์ใช้จริงไม่ได้จนกว่าทีมหุ่นจะทำ R1–R5 ใน `docs/robot-code-changes.md`
   - งานเว็บทำและเทสได้ก่อน ระหว่างนั้นปุ่มจะ disabled อัตโนมัติ
   - ใครเป็นคนทำ: ผู้ใช้เอง / ทีมหุ่น / ให้ agent แก้ `~/ros2_ws` (ต้องสั่งชัดเจน เพราะอยู่นอก repo นี้)
3. **รีเซ็ตล้มแล้วทำอะไร:** แนะนำ "กลับ running ไม่บันทึก แสดง error ให้กดใหม่หรือจบเอง" · ทางเลือก: ปิดซิมอัตโนมัติ (ปลอดภัยกว่าแต่เสีย Gazebo)
4. **เลข "ทดลองครั้งที่" นับต่อผู้ใช้ และต่อจากเลขที่บันทึกล่าสุด** (หลัง backend รีสตาร์ต เลขของครั้งที่ไม่ได้บันทึกอาจถูกใช้ซ้ำ แต่ในประวัติไม่ซ้ำ) · ทางเลือก: เก็บตัวนับถาวร (ต้องเพิ่มคอลัมน์/ตาราง)

## 14. ความเสี่ยง

- **state ค้างใน `maze_solver` หลังรีเซ็ต** (ฟิลด์ที่ mixin สร้างเอง) → เทสฝั่งหุ่นเทียบ `vars()` ของโหนดที่รีเซ็ตกับโหนดใหม่ (R5)
- **ย้ายหุ่นแล้วชนกัน:** ถ้าหุ่นตัวหนึ่งจอดอยู่ตรงจุดเกิดของอีกตัว set_pose ทีละตัวอาจซ้อนกันชั่วขณะ → sim_reset ย้ายเรียงจากตัวท้ายแถว (`mbotN` → `mbot1`) และยกขึ้น z = 0.06 ม. เท่าตอน spawn · ถ้ายังมีปัญหาใช้ `set_pose_vector` ภายหลัง
- **ข้อความ `/maze_team/state` เก่าค้าง** (TRANSIENT_LOCAL depth 10): backend subscribe แบบ volatile จึงไม่ได้รับซ้ำ · solver ต้องกรองด้วย run_id เอง (R4)
- **บันทึกล้มกลางทาง** ทำให้ recorder ค้าง `ended` ขณะซิมยังวิ่ง: ตั้งใจให้ใช้ปุ่มบันทึก/ทิ้งเดิมได้ แต่ช่วงนั้นไม่มีการบันทึกรอบ
- `isServiceServerAvailable()` อาจเป็น false ชั่วครู่หลังโหนดเพิ่งขึ้น (DDS discovery) → ปุ่มจะ disabled 1–2 วินาทีแรกหลัง running เป็นเรื่องปกติ
