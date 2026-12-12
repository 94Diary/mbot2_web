# สิ่งที่ต้องแก้ในโค้ดหุ่น (ros2_ws)

ให้เว็บและตัวเชื่อมใช้งานได้ตามที่ออกแบบ ทีมโค้ดหุ่นต้องเปิดค่าต่างๆ ให้ปรับจากภายนอกได้ และส่งเหตุการณ์ออกมาเป็น topic
แพ็กเกจที่เกี่ยว: `mbot2_description`, `mbot2_control`

## ต้องมีก่อน (ตัวเชื่อม v0–v2)

| # | เรื่อง | ตอนนี้ | ต้องเป็น |
|---|---|---|---|
| 1 | เลือกโลกในซิม | `two_mbot2.launch.py` ล็อกโลกไว้ที่ `mbot2_seed7_maze` | รับ `world:=<ชื่อ>` (หรือ path เต็ม) |
| 2 | จำนวนหุ่น | มี `robot_count:=2\|3` แล้ว | รองรับ 1–4 |
| 3 | headless | มี `headless:=true\|false` แล้ว | คงไว้ |
| 4 | ค่าตั้งหุ่น | ฝังในโค้ด | ROS parameter: `junction_wait` (วินาที), `max_speed` (ม./วินาที) ส่งผ่าน launch |
| 5 | โฟลเดอร์ worlds | ไฟล์ใน install share | ให้ launch อ่าน worlds จาก source dir ได้ (ไฟล์ที่เพิ่มใหม่ไม่ต้อง build ใหม่) |
| 6 | rosbridge | เปิดแยกเอง | ตัวเชื่อมเปิดให้ (ไม่ต้องแก้โค้ดหุ่น) ต้องลง `ros-humble-rosbridge-suite` |

## ต้องมีเพื่อหน้าควบคุม/ประวัติ (ตัวเชื่อม v3)

ส่งต่อหุ่น (`/<ns>/…`) หรือรวมที่ topic กลาง:

| topic | ชนิด (เสนอ) | ใช้ทำ |
|---|---|---|
| `/<ns>/pose` | geometry_msgs/Pose2D หรือ Odometry | ตำแหน่งบนแผนที่ |
| `/<ns>/battery` | sensor_msgs/BatteryState | แบตบนการ์ด (ซิม = ค่าจำลอง) |
| `/<ns>/status` | std_msgs/String | ข้อความสถานะใต้ชื่อหุ่น |
| `/maze/events` | custom: `{ns, kind, x, y, id, branches}` | **ทางแยก** (kind=junction) · **ทางตัน** (dead_end) · ถึงเป้าหมาย (goal) |
| `/maze/edges` | custom: `{from, to, path[], visitor}` | เส้นที่หุ่นเดิน + ใครผ่านก่อน |
| `/<ns>/log` | custom: `{level, msg, kind}` | Log สดบนเว็บ |
| `/<ns>/cmd_mode` (sub) | std_msgs/String `explore\|shortcut` | ปุ่มโหมดบนการ์ด |
| `/team/estop` (sub) | std_msgs/Empty | หยุดทุกตัว |
| `/team/heartbeat` (sub) | std_msgs/Empty ทุก 0.5 วินาที | ถ้าขาดเกิน 1–2 วินาที **หุ่นต้องหยุดเอง** (สำคัญมากกับหุ่นจริง) |

ตอนจบภารกิจ ตัวเชื่อมจะรวมข้อมูลเหล่านี้เป็น `map.json` + `log.ndjson` (ฟอร์แมตใน data-model.md)
ถ้าโค้ดหุ่นมีแผนที่ร่วมของทีมอยู่แล้ว (shared map ของทางแยก/กิ่ง) ให้ publish ตัวนั้นออกมาตรงๆ จะง่ายที่สุด

## หุ่นจริง (ตัวเชื่อม v4)

- launch สำหรับหุ่นจริง (ยังไม่มี — ดู toRealbot.md)
- วิธีค้นหาหุ่นในวง Wi-Fi (เช่น ให้หุ่นประกาศตัว หรือรายการ IP ใน config)
- failsafe หยุดเองเมื่อขาด heartbeat
- ค่าแบตจริงจาก CyberPi

## ตรวจเครื่อง (doctor) จะเช็กอะไร

`/opt/ros/humble` · `ign gazebo` (Fortress) · `~/ros2_ws/src/mbot2_description` · `rosbridge_server` · WSLg (`$WAYLAND_DISPLAY` / `$DISPLAY`) · `git rev-parse HEAD` ของ ros2_ws

## รีเซ็ตซิมโดยไม่ปิด Gazebo (ปุ่ม "รีเซ็ต" บนเว็บ · 12 ธ.ค. 2569)

spec: `docs/superpowers/specs/2026-12-12-sim-reset-design.md` · ปุ่มบนเว็บจะ disabled เองจนกว่าจะมีบริการ `/maze_sim/reset`
เว็บเรียกแค่ `/maze_sim/reset` (Trigger, request ว่าง) แล้วรอ `/maze_team/state` ที่ `run_id` เปลี่ยน · **เว็บไม่ publish อะไรเลย** การหยุด ย้าย และปล่อยหุ่นเป็นงานของโค้ดหุ่นทั้งหมด

### สัญญาที่เว็บพึ่ง (ห้ามเปลี่ยนชื่อ/ชนิดโดยไม่แจ้งทีมเว็บ)

| ชื่อ | ชนิด | ผู้ให้บริการ/ผู้ส่ง | สัญญา |
|---|---|---|---|
| `/maze_sim/reset` | `std_srvs/srv/Trigger` | โหนด `sim_reset` | ตอบภายใน 10 วินาที · `success=true` เมื่อทุกตัวหยุด ล้าง state ย้ายกลับจุดเกิดครบ และส่ง `go` แล้ว · `success=false` + `message` สั้น (ไทยหรืออังกฤษ ≤ 200 ตัว) เมื่อไม่สำเร็จ · กำลังรีเซ็ตอยู่ → `success=false`, `message="busy"` |
| `/maze_team/state` | `std_msgs/String` JSON (เดิม) | `team_coordinator` | หลังรับ `stop` ต้อง publish state ที่ **`run_id` ใหม่** (string ไม่ว่าง) และ `run_started_at` ใหม่ภายใน 1 วินาที · state หลังรีเซ็ตต้องว่างเหมือนเพิ่งเปิด (junctions ว่าง, goal null) |

### R1. `mbot2_description/launch/two_mbot2.launch.py`
- `bridge_arguments(..., include_clock=True)` เพิ่ม `f'/world/{world_name}/set_pose@ros_gz_interfaces/srv/SetEntityPose'` (ros_gz_bridge 0.244 ที่ติดตั้งอยู่รองรับ · ทุกโลกโหลด `user-commands-system` แล้ว)
- เพิ่ม `Node(package='mbot2_control', executable='sim_reset', name='sim_reset', condition=IfCondition(start_controllers), parameters=[...])` ใน `world_actions`
  - parameters: `world_name` (= `world['gz_name']`), `robot_names` (string[]), `spawn_x`, `spawn_y`, `spawn_yaw` (double[] หน่วย ม./ม./เรเดียน ตามลำดับเดียวกับ `spawns`), `spawn_z` (0.06 ม.), `release_interval_s` (8.0 = เท่ากับ `delay_seconds=index * 8.0` ตอนเปิด)
  - ตารางจุดเกิดยังอยู่ที่ `world_profiles.py` ที่เดียว

### R2. โหนดใหม่ `mbot2_control/sim_reset.py` (+ entry point `sim_reset` ใน `setup.py`, `<depend>std_srvs</depend>` และ `<depend>ros_gz_interfaces</depend>` ใน `package.xml`)
- service `/maze_sim/reset` (Trigger) · client `/world/<world_name>/set_pose` (`ros_gz_interfaces/srv/SetEntityPose`) · publisher `/maze_team/reset` (QoS RELIABLE, VOLATILE, depth 10)
- ลำดับ:
  1. ถ้ากำลังรีเซ็ตอยู่ → `success=false`, `message="busy"`
  2. สร้าง `reset_id` (uuid hex) → publish `{"phase":"stop","reset_id":…}`
  3. รอ 0.5 วินาที (ให้ทุก solver ส่ง Twist ศูนย์และหุ่นหยุดนิ่ง)
  4. เรียก set_pose ทีละตัว เรียงจาก**ตัวท้ายแถวไปตัวหน้า** (`mbotN` → `mbot1`) ด้วย `entity.name = <ns>`, position `(spawn_x, spawn_y, spawn_z)`, orientation จาก `spawn_yaw` · timeout ตัวละ 2 วินาที
  5. ตัวใดล้ม → ตอบ `success=false`, `message="set_pose <ns> ไม่สำเร็จ"` **ไม่ส่ง go** (หุ่นค้างหยุดนิ่ง ผู้ใช้กดรีเซ็ตใหม่หรือจบภารกิจ)
  6. ครบ → publish `{"phase":"go","reset_id":…,"release_delay_s":{"mbot1":0.0,"mbot2":8.0,…}}` → ตอบ `success=true`, `message="reset <reset_id>"`
- ระวัง: ห้ามรอ future ของ set_pose แบบบล็อกใน callback ของ executor แบบเธรดเดียว · ใช้ `async def` callback + `await client.call_async(...)` หรือ `MultiThreadedExecutor` + `ReentrantCallbackGroup`

### R3. `team_coordinator.py`
- subscribe `/maze_team/reset` (QoS เดียวกับ R2)
- `phase == "stop"` → `self.ledger = TeamLedger(<พารามิเตอร์เดิมทั้ง 3 ตัว>)`, `run_id = uuid4().hex`, `run_started_at = now (UTC ISO)` แล้ว `_publish_state()` ทันที
- `phase == "go"` → ไม่ต้องทำอะไร
- `reset_id` ซ้ำ (ได้ซ้ำ) → ไม่ทำซ้ำ

### R4. `maze_solver.py` (+ mixin ใน `solver_parts/`)
- refactor: ย้ายทุกฟิลด์ "ต่อรอบ" ใน `__init__` (ราวบรรทัด 170–365 และฟิลด์ที่ mixin สร้างเองภายหลัง ซึ่ง grep `self\.[a-z_]+ = ` ใน `solver_parts/` เจอ 134 ชื่อ) ไปไว้ใน `_init_run_state()` · `__init__` เรียกเมธอดนี้ · พารามิเตอร์, publisher, subscription, sensor ไม่ย้าย
- subscribe `/maze_team/reset`:
  - `stop` → publish `Twist()` ทันที → เข้าโหมดพัก (ทุก tick ส่ง `Twist()` และไม่อ่าน sensor/ไม่ส่ง report) → `_init_run_state()` → `run_id` ใหม่ → จำ `run_id` ของ team state ล่าสุดไว้ แล้ว**ทิ้ง** `/maze_team/state` และ `/maze_team/decision` ที่ยังเป็น run_id นั้น
  - `go` → รอ `release_delay_s[<ns>]` วินาที (นาฬิกา steady เหมือน TimerAction ตอนเปิด) แล้วเริ่มที่ `SEARCH` เหมือนเพิ่งเกิด (ด่านปล่อยออกจากจุดเริ่มทีละตัวของทีมยังทำงานตามเดิม)
  - ไม่ได้รับ `go` ภายใน 30 วินาทีหลัง `stop` → พักต่อไป (ห้ามออกเดินเอง)
- หุ่นหยุดด้วยคำสั่งของโค้ดหุ่นเอง เว็บไม่ส่ง `/cmd_vel`

### R5. เทสฝั่งหุ่น (pytest ไม่ต้องเปิด Gazebo)
- `TeamLedger` ใหม่หลัง `stop` เท่ากับตัวที่สร้างใหม่ (snapshot เท่ากัน)
- solver: `vars()` ของโหนดหลัง `_init_run_state()` (ตัดฟิลด์ ROS/พารามิเตอร์ออก) เท่ากับโหนดที่สร้างใหม่ → จับฟิลด์ที่ลืมล้าง
- `sim_reset`: set_pose ล้มตัวเดียว → ไม่ publish `go` และตอบ `success=false` · กดซ้ำระหว่างทำ → `busy`
- ทดสอบมือ (ผู้ใช้สั่งเปิดซิมเอง):
  - `ros2 service call /maze_sim/reset std_srvs/srv/Trigger` → หุ่นกลับจุดเกิดแล้วออกทีละตัว
  - `ros2 topic echo /maze_team/state --once` เห็น `run_id` ใหม่และ junctions ว่าง

## แก้บั๊กตัวนำซ้ำตอนเริ่ม (2026-12-13)

อาการ: ซิม 3 ตัว บางรอบ mbot2 ตัดสินว่าเป็นตัวนำทั้งที่ mbot1 ยังอยู่ข้างหน้า แล้วเห็น mbot1 เป็นกำแพง หมุนกลับไปเจอ mbot3 และค้าง (มีมาก่อนงานรีเซ็ต)

สาเหตุ: solver ส่ง POSE จาก `tick` ซึ่งเดินตามนาฬิกาซิม แต่ coordinator ตัดหุ่นที่ไม่ส่ง POSE เกิน 4 วินาทีตามเวลาจริง ตอน Gazebo ชะงัก (ระหว่าง spawn ตัวถัดไป) mbot1 จึงหลุดจาก `/maze_team/state` ชั่วคราว

การแก้ (ไม่เปลี่ยน interface `/maze_team/*`):
- `maze_solver` มี parameter `start_leader` (bool) · `two_mbot2.launch.py` ส่ง `True` ให้ตัวแรกในแถว spawn ตัวอื่น `False` · ไม่ตั้งค่า (หุ่นจริง) = ใช้ heuristic เดิมจาก team map · ค่านี้ใช้ต่อหลังรีเซ็ต
- ส่ง POSE เพิ่มจาก heartbeat timer นาฬิกา STEADY ทุก 0.25 วินาที (`_pose_heartbeat` → `_send_team_pose`) ใช้ `last_team_pose_at` ร่วมกับ tick จึงยังส่งไม่เกิน 1 ครั้งต่อ 0.5 วินาที · เงียบตอนไม่มี pose หรือพักระหว่างรีเซ็ต · ไม่แตะคำสั่งมอเตอร์
- เทส: `mbot2_control/test/test_start_leader.py`
