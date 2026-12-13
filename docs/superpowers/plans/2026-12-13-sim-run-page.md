# หน้ารันซิมและคอนโซล Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ผังเขาวงกตจากไฟล์สนาม (ตัวอย่างก่อนรัน + พื้นหลังแผนที่), นาฬิกาหยุดเมื่อหุ่นถึงครบ, บันทึก/ทิ้งผลตอนหุ่นถึงครบโดยซิมยังเปิดแล้วรีเซ็ตต่อได้ (ปุ่ม 4 ปุ่ม มีป๊อปอัปยืนยันทุกปุ่ม), เวลารายตัวสดและในประวัติ

**Architecture:** backend เพิ่ม parser `.sdf` → สี่เหลี่ยม (endpoint `GET /sim/worlds/:world/layout`), ขยายเงื่อนไข `/mission/save`·`/mission/discard` ให้รับรอบที่ถึงครบ (ไม่มี endpoint ใหม่สำหรับปุ่ม) และค่าที่คำนวณจาก `goalAt`/`reached_goal_at` ที่มีอยู่ · frontend เพิ่ม feature `WorldLayout` ใช้ทั้งหน้าเชื่อมหุ่น, `MazeMap`, หน้ารายละเอียด และปรับหัวภารกิจเป็นตารางสถานะ · ไม่มี migration

**Tech Stack:** Express 5, node:test, `node:sqlite`/pg (ไม่แตะ schema) · React 19, Vitest + Testing Library, Playwright

**Spec:** `docs/superpowers/specs/2026-12-13-sim-run-page-design.md` · contract: `docs/api.md` ส่วน "หน้ารันซิมและคอนโซล (2026-12-13)" · `docs/data-model.md` ส่วน "missions.duration_s และเวลารายตัว"

## Global Constraints

- ห้ามเพิ่ม dependency (parser `.sdf` เขียนเอง)
- ห้าม publish topic, ห้าม ROS service/client ใหม่, ห้าม spawn process ใหม่ · รีเซ็ตผ่าน `POST /sim/reset` เดิมเท่านั้น
- ไม่มี migration: ไม่แก้ `backend/src/db/schema.sql`, `db/index.js`, `backend/migrations/postgres/`
- ชื่อฟิลด์ `snake_case` · เวลา ISO 8601 UTC · วินาทีปัด 0.1 · พิกัดเมตรปัด 3 ตำแหน่ง · yaw เรเดียน
- ขีดจำกัด layout: ไฟล์ ≤ 2 MB (`2 * 1024 * 1024`), รูป ≤ 10,000
- `localStorage` key `mbot2.mapLayout` ค่า `'1'`/`'0'` · ค่าเริ่มต้นปิด
- ปุ่มและป๊อปอัปตามตาราง spec ข้อ 5 และ 9 (ผู้ใช้อนุมัติแล้ว) · ข้อความ UI ตาม spec ข้อ 9 ทุกตัวอักษร · ใช้คำว่า "เป้าหมาย" · สี/ระยะจาก `styles/tokens.css` เท่านั้น
- ห้ามเพิ่ม lint warning · แก้ไฟล์ไหนให้แก้ warning ในไฟล์นั้นด้วย
- Node: `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"` ก่อนทุกคำสั่ง · ห้ามเปิดซิมจริง · ห้าม commit (ผู้ใช้ commit เอง)
- baseline: backend 486 tests / 485 pass / 1 skip · frontend vitest 26 files / 256 tests

## Review Focus

1. **ชื่อสนามแปลกใน path** (`..`, `%2F`, `Map1.sdf`, ชื่อที่ไม่อยู่ในรายการ) → 404 เสมอ ไม่อ่านไฟล์ (เทสใน Task B1)
2. **บันทึกตอนถึงครบแล้วถูกปฏิเสธ (ชื่อยาว / รอบของคนอื่น) หรือ "บันทึกแล้วจบ" ล้มกลางทาง** → รอบยัง `recording` ไม่ถูกปิด และไม่ปิดซิม (เทสใน B3 และ F4)
3. **หุ่นถึงครบแล้วรีเซ็ต** → รอบใหม่ `finished_at` เป็น null นาฬิกาเดินใหม่ (เทส `discard()` ล้าง `finishedMs` ใน Task B2)
4. **localStorage ถูกบล็อก (โหมดส่วนตัว)** → สวิตช์ยังกดได้ในหน้านั้น ไม่พัง (เทสใน Task F2)
5. **สนามไม่มีรูปที่รู้จัก / ไฟล์หายหลังเลือก** → สถานะว่าง/ผิดพลาด แต่ปุ่มรันยังกดได้ (เทสใน Task B1 และ F1)

## ลำดับและการทำขนาน

```
[backend-builder]  B1 ─► B2 ─► B3          (ทำตามลำดับ เพราะ B2/B3 แก้ recorder.js ทั้งคู่ · B1 แยกได้)
[ui-builder]       F1 ─► F2 ─► F3 ─► F4 ─► F5
                   (ขนานกับ backend ได้ทั้งหมด ยึด contract ใน api.md · mock API ในเทส)
[qa-reviewer]      Q1 หลัง B3 และ F5 เสร็จ (model: opus)
```

---

### Task B1 [backend-builder]: parser ผังสนาม + `GET /sim/worlds/:world/layout`

**Files:**
- Create: `backend/src/sim/worldLayout.js`
- Modify: `backend/src/sim/routes.js`, `backend/src/app.js`
- Test: `backend/test/world-layout.test.js`

**Interfaces:**
- Produces:
  - `parseWorldLayout(sdfText: string, { maxShapes = 10000 } = {}) → { frame: 'world', bounds: {min_x,min_y,max_x,max_y}|null, lines: Rect[], walls: Rect[], starts: Rect[], goals: Rect[] }` · `Rect = { x, y, w, h, yaw }` · รูปเกิน `maxShapes` → throw `HttpError(422, 'WORLD_UNREADABLE', 'อ่านผังของสนามนี้ไม่ได้')`
  - `createWorldLayoutReader({ dir: string, maxBytes = 2 * 1024 * 1024, maxShapes = 10000 }) → { read(world: string): Promise<Layout & { world }> }` · cache `Map` key = world, เก็บ `{ mtimeMs, size, layout }` · ENOENT → `HttpError(404, 'NOT_FOUND', 'ไม่พบสนามนี้')` · ใหญ่เกิน/อ่านไม่ได้ → 422 `WORLD_UNREADABLE`
  - `createSimRouter({ db, service, listWorlds, worldLayout })`
  - `createApp({ …, worldLayout })` ค่าเริ่มต้น `createWorldLayoutReader({ dir: worldDirs(wsPath).installed })`

- [ ] **Step 1: เขียนเทสที่ล้ม** ใน `test/world-layout.test.js`
  - `parseWorldLayout classifies lines walls starts goals`: fixture string มี model `maze` > link > visual 4 ตัว: เส้นดำ `size 0.025 0.4 0.001` diffuse `0 0 0 1` · กำแพง `0.4 0.02 0.1` diffuse `0.35 0.38 0.42 1` · แผ่นแดง `0.3 0.3 0.001` diffuse `0.9 0.05 0.05 1` · แผ่นฟ้า `0.3 0.3 0.001` diffuse `0.02 0.27 0.9 1` · พื้นขาว `5 5 0.01` diffuse `1 1 1 1` · ground_plane ที่ geometry เป็น `<plane>` · `<collision>` box → `assert.equal(lines.length,1)`, `walls 1`, `goals 1`, `starts 1`
  - `tall blue wall is a wall`: box `0.04 6.44 0.15` diffuse `0 0.5 1 1` → อยู่ใน `walls` ไม่อยู่ใน `starts`
  - `composes model and visual poses in 2D`: model pose `1 2 0 0 0 1.5708`, visual pose `1 0 0 0 0 0`, size `0.2 0.1 0.001` ดำ → rect `x≈1`, `y≈3` (±0.001), `yaw≈1.571`
  - `skips tilted shapes`: visual pose roll `0.5` → ไม่มีใน array ใด
  - `ignores visuals inside comments`: `<!-- <visual name="x">…</visual> -->` → ไม่นับ
  - `bounds cover rotated corners`: rect เดียว `w 1 h 0 yaw π/2` ที่ (0,0) → bounds `min_y ≈ -0.5`, `max_y ≈ 0.5`
  - `empty world`: ไม่มี box → ทุก array `[]`, `bounds === null`
  - `too many shapes`: `maxShapes: 2` กับ 3 รูป → throw code `WORLD_UNREADABLE`
  - API (ใช้ `startTestApp` ที่ส่ง `listWorlds: () => ['Map1']`, `worldLayout: createWorldLayoutReader({ dir: tmp })`, fixture `tmp/Map1.sdf`):
    - ไม่ล็อกอิน → 401 · guest (`POST /auth/trial` แล้วเรียก) → 403 `TRIAL_NOT_ALLOWED`
    - member: `/sim/worlds/Map1/layout` → 200, `body.world === 'Map1'`, `frame === 'world'`, มี 4 array
    - `/sim/worlds/Nope/layout`, `/sim/worlds/..%2FMap1/layout`, `/sim/worlds/Map1.sdf/layout` → 404 `NOT_FOUND` · ชื่อที่ไม่อยู่ใน `listWorlds()` ต้องไม่เรียก `read()` (ใช้ reader ปลอมนับครั้ง)
    - ไฟล์ 2 MB + 1 byte (`maxBytes` จริง) → 422 `WORLD_UNREADABLE`
    - เรียก 2 ครั้ง → parse ครั้งเดียว (ส่ง reader ที่ห่อ `parseWorldLayout` ผ่าน option `parse` สำหรับเทส หรือเช็กผลเป็น object เดิม `===`) · `utimes` เปลี่ยน mtime + เนื้อหาใหม่ → ได้ค่าใหม่

- [ ] **Step 2: รันให้ล้ม** `cd backend && node --test test/world-layout.test.js` → FAIL (module not found)

- [ ] **Step 3: เขียน `src/sim/worldLayout.js`**
  - ตัด `<!--…-->` และ `<?…?>` ก่อน · tokenizer เชิงเส้น `/<(\/?)([A-Za-z_][\w:.-]*)[^>]*?(\/?)>|([^<]+)/g` · เก็บ stack ของ frame `{ tag, pose: null, children }`
  - `<pose>` ที่ปิดแล้ว ใส่เป็น pose ของ parent เมื่อ parent tag เป็น `model`/`link`/`visual` · `<size>` ใต้ `box` ใต้ `geometry` ใต้ `visual` · `<diffuse>`/`<ambient>` ใต้ `material` ใต้ `visual`
  - เก็บ visual พร้อม reference ของ frame บรรพบุรุษ (model ซ้อนได้, link) แล้ว **คำนวณ transform หลัง parse จบ** (pose ของ model อาจอยู่หลัง link)
  - compose 2D: `(px + cx·cos pθ − cy·sin pθ, py + cx·sin pθ + cy·cos pθ, pθ + cθ)` · |roll| หรือ |pitch| > 0.01 ชั้นใดก็ตาม → ข้าม
  - จัดชนิดตาม spec 6.1 ข้อ 5 ตามลำดับ · ปัด 3 ตำแหน่ง
  - reader: ใช้ `fs/promises` `stat` → เกิน `maxBytes` = 422 → `readFile(join(dir, `${world}.sdf`), 'utf8')`
- [ ] **Step 4: route** ใน `sim/routes.js`: `router.get('/sim/worlds/:world/layout', requirePerm('console.use'), …)` · `if (!listWorlds().includes(req.params.world)) throw notFound('ไม่พบสนามนี้')` ก่อน `worldLayout.read()` · ตอบ `{ world, ...layout }` · wire ใน `app.js`
- [ ] **Step 5: รันผ่าน** `node --test test/world-layout.test.js` → PASS · แล้ว `node --test test/sim.test.js` → PASS
- [ ] **Step 6: เช็กกับไฟล์จริงแบบอ่านอย่างเดียว** `node -e` เรียก `parseWorldLayout` กับ `~/ros2_ws/src/mbot2_description/worlds/MapReal1.sdf` → lines 27 (ln 25 + start_lead_in + goal_parking_line), walls 4, starts 1, goals 1 (แนบตัวเลขในรายงาน)

---

### Task B2 [backend-builder]: `finished_at`, เวลารายตัว, `duration_s`

**Files:**
- Modify: `backend/src/missions/recorder.js`, `backend/src/missions/repo.js`
- Test: `backend/test/run-page-times.test.js`

**Interfaces:**
- Produces:
  - `export function elapsedSeconds(fromIso: string|null, toIso: string|null): number|null` (ปัด 0.1, ติดลบ → 0, parse ไม่ได้ → null)
  - `MissionRecorder#status()` เพิ่ม `finished_at: string|null`, `goal_elapsed_s: Record<string, number>`
  - `MissionRecorder#summary().duration_s` ตาม spec ข้อ 5
  - `getMission()` → `robots[i].goal_elapsed_s: number|null`

- [ ] **Step 1: เทสที่ล้ม** (recorder ใช้ `now` ปลอมที่เลื่อนได้, team state `{ robots: { mbot1: { x:0, y:0, state:'GOAL_REACHED' } } }`):
  - `goal_elapsed_s per robot`: begin `robotCount: 2` ที่ t0 · observe mbot1 GOAL ที่ t0+85_100ms → `status().goal_elapsed_s` `deepEqual { mbot1: 85.1 }`, `finished_at === null`
  - `finished_at when all reached`: mbot2 ที่ t0+133_400 → `finished_at === iso(t0+133400)` · observe ซ้ำภายหลังไม่เปลี่ยนค่า
  - `duration_s stops at finish`: `end()` ที่ t0+220_000 → `summary().duration_s === 133`, `summary().ended_at === iso(t0+220000)`
  - `duration_s without finish`: ถึงตัวเดียวแล้ว end ที่ t0+220_000 → `220`
  - `discard clears finish`: หลัง `discard()` + `begin()` → `finished_at === null`, `goal_elapsed_s` `{}`
  - `idle status`: `finished_at === null`, `goal_elapsed_s` `deepEqual {}`
  - `elapsedSeconds`: `('2026-12-13T08:00:00.000Z','2026-12-13T08:01:25.100Z') === 85.1` · `(x, null) === null` · `('bad', x) === null` · ค่าย้อนเวลา → `0`
  - `getMission adds goal_elapsed_s`: `saveMission` ด้วย summary ที่มี robots ถึง/ไม่ถึง → `85.1` / `null`
- [ ] **Step 2: รันให้ล้ม** `node --test test/run-page-times.test.js` → FAIL
- [ ] **Step 3: แก้ recorder** (`finishedMs` ใน `discard()`, ตั้งใน `observe()` เมื่อ `Object.keys(goalAt).length >= meta.robotCount`) และ `repo.getMission` (map robots ด้วย `elapsedSeconds(row.started_at, r.reached_goal_at)`)
- [ ] **Step 4: รันผ่าน** `node --test test/run-page-times.test.js test/missions.test.js test/sim-reset-api.test.js` → PASS ทั้งหมด

---

### Task B3 [backend-builder]: บันทึก/ทิ้งผลตอนหุ่นถึงครบ (ซิมยังเปิด)

**Files:**
- Modify: `backend/src/missions/recorder.js`, `backend/src/missions/saver.js`, `backend/src/missions/routes.js`
- Test: `backend/test/save-when-finished.test.js`

**Interfaces:**
- Consumes: `finishedMs` จาก B2
- Produces: `MissionRecorder#canClose(): boolean` · `MissionRecorder#closeIfFinished(): void` (→ `end('finished')`) · `/mission/save` และ `/mission/discard` ตามตารางใน api.md ("POST /mission/save และ POST /mission/discard (เงื่อนไขเปลี่ยน)") · ไม่มี route ใหม่ ไม่มี audit action ใหม่

- [ ] **Step 1: เทสที่ล้ม** (ใช้ `fakeRunner`/`fakeReset` แบบ `test/sim-reset-api.test.js`, robot_count 1, ส่ง team state `GOAL_REACHED` ให้ถึงครบ):
  - `save before finish is refused`: recording ยังไม่ถึง → save 409 `NOT_ENDED` · discard 409 `RUNNING`
  - `save when finished keeps sim running`: ถึงครบ → save 201 · `GET /missions/:id` `env.end_reason === 'finished'` · `duration_s` = วินาทีถึงเป้าหมาย · `GET /sim/state` `state === 'running'` · `GET /mission/current` `phase === 'idle'` · audit `mission.save` 1 แถว
  - `discard when finished`: 204 · ไม่มีภารกิจใหม่ · ซิมยัง `running`
  - `rejected save leaves the round open`: `map_name` 61 ตัว → 400 · รอบของคนอื่น (user B ไม่มี `data.view`) → 403 · ทั้งสองกรณี `phase` ยัง `recording`
  - `reset after saving`: หลัง save → `/sim/reset {save:false}` 202 → fake Trigger success + run ใหม่ → `attempt === 2` · `/sim/reset {save:true}` หลัง save → 409 `NOTHING_TO_SAVE`
  - `stop after saving`: `/sim/stop?wait=1` → ไม่มีภารกิจเพิ่ม · mission `idle`
- [ ] **Step 2: รันให้ล้ม** `node --test test/save-when-finished.test.js` → FAIL
- [ ] **Step 3: implement** ตาม spec ข้อ 5 "recorder: เมธอดเพิ่ม" และ "saver และ route" · `closeIfFinished()` เรียกหลังผ่านทุกการตรวจ (รวม `map_name` ใน route) ก่อน `summary()`
- [ ] **Step 4: รันผ่าน** `node --test test/save-when-finished.test.js test/missions.test.js test/sim-reset-api.test.js` → PASS (เทสเดิมไม่แก้ assertion)
- [ ] **Step 5: ชุดเต็ม** `cd backend && npm test` → fail 0 · `grep -rn "cmd_vel\|createPublisher\|createClient" backend/src` ผลเท่าเดิม

---

### Task F1 [ui-builder]: `WorldLayout` + ตัวอย่างผังในหน้าเชื่อมหุ่น

**Files:**
- Create: `frontend/src/features/console/WorldLayout.jsx`, `frontend/src/features/console/useWorldLayout.js`, `frontend/src/features/console/WorldLayout.test.jsx`
- Modify: `frontend/src/pages/console/Connect.jsx`, `frontend/src/pages/console/Connect.test.jsx`

**Interfaces:**
- Consumes: `GET /api/v1/sim/worlds/:world/layout` (api.md)
- Produces:
  - `useWorldLayout(world: string|null, enabled: boolean) → { loading, data, error, reload }` (ไม่เรียก API เมื่อ `!enabled || !world`; ใช้ `useAsync` key `layout:${world}`; `encodeURIComponent(world)`)
  - `useLayoutToggle() → [on: boolean, setOn(next: boolean)]` (key `mbot2.mapLayout`, try/catch ทั้งอ่านและเขียน)
  - `layoutPoints(layout) → [x,y][]` (มุม bounds 4 จุด หรือ `[]`)
  - `LayoutShapes({ layout, x, y, faint = false })` → `<g data-testid="layout">` วาดแต่ละ rect เป็น `<polygon>` 4 มุม (หมุนตาม yaw) · ลำดับ walls → lines → starts → goals · `faint` ลด opacity (เส้น ≈ 0.22, กำแพง ≈ 0.4, แผ่น ≈ 0.3) · ไม่ faint: เส้น `var(--ink)`, กำแพง `var(--ink)` 0.6, start `var(--blue)` 0.5, goal `var(--red)` 0.5
  - `WorldPreview({ world, trial })` สถานะตาม spec ข้อ 9 · SVG `role="img"` `aria-label={\`ตัวอย่างผังสนาม ${world}\`}` · ป้าย "จุดเริ่ม"/"เป้าหมาย" ที่แผ่นแรก · ขนาด `ขนาดราว ${w} × ${h} ม.` (ทศนิยม 1)

- [ ] **Step 1: เทสที่ล้ม** ใน `WorldLayout.test.jsx` (mock `api`):
  - render `WorldPreview` → loading `Skeleton` → แล้วมี `polygon` 4 อัน (fixture 1 รูปต่อชนิด) และข้อความ "ขนาดราว 3.5 × 2.4 ม."
  - `bounds: null` → "สนามนี้ไม่มีผังที่แสดงได้ · ยังรันซิมได้ตามปกติ"
  - api reject → "ดูตัวอย่างผังไม่ได้ · ยังรันซิมได้ตามปกติ" + ปุ่ม "ลองใหม่" เรียก api อีกครั้ง
  - `trial` → ไม่เรียก api · "เข้าสู่ระบบเพื่อดูผังสนามจริง"
  - `LayoutShapes` rect `{x:0,y:0,w:1,h:0.2,yaw:Math.PI/2}` กับ `x=(v)=>v*100`, `y=(v)=>-v*100` → จุดของ polygon มี y ≈ ±50
- [ ] **Step 2: รันให้ล้ม** `npx vitest run src/features/console/WorldLayout.test.jsx` → FAIL
- [ ] **Step 3: implement** ไฟล์ทั้งสอง + วาง `<WorldPreview world={form.world} trial={trial} />` ใน `SimForm` ใต้ `Select` สนาม
- [ ] **Step 4: เพิ่มเทสใน `Connect.test.jsx`**: เปลี่ยนสนามใน Select → api ถูกเรียกด้วย path ของสนามใหม่ · ปุ่มรันยังกดได้ขณะ layout error
- [ ] **Step 5: รันผ่าน** `npx vitest run src/features/console/WorldLayout.test.jsx src/pages/console/Connect.test.jsx` → PASS

---

### Task F2 [ui-builder]: ผังซ้อนใน `MazeMap` + สวิตช์

**Files:**
- Modify: `frontend/src/features/console/MazeMap.jsx`, `frontend/src/pages/console/Control.jsx`, `frontend/src/pages/console/MissionDetail.jsx`
- Test: `frontend/src/features/console/MazeMap.test.jsx` (สร้างถ้ายังไม่มี), `frontend/src/features/console/WorldLayout.test.jsx`

**Interfaces:**
- Consumes: `LayoutShapes`, `layoutPoints`, `useWorldLayout`, `useLayoutToggle` จาก F1
- Produces: `MazeMap({ map, focus, live, label, colors, layout = null })` · `useProjection(map, layout)` รวม `layoutPoints(layout)` · ผังอย่างเดียวไม่มีจุดหุ่นก็ไม่ขึ้น "ยังไม่มีข้อมูลแผนที่"

- [ ] **Step 1: เทสที่ล้ม**
  - `MazeMap` ไม่มี `layout` → ไม่มี `[data-testid=layout]` · มี `layout` → มี และอยู่ก่อน polyline ของเส้นหุ่นใน DOM
  - `MazeMap` map ว่าง + layout → ไม่แสดงข้อความ "ยังไม่มีข้อมูลแผนที่"
  - `useLayoutToggle` ค่าเริ่มต้น `false` · `setOn(true)` → `localStorage.getItem('mbot2.mapLayout') === '1'` · mount ใหม่ได้ `true` · `localStorage.setItem` โยน → ไม่ throw และค่าใน state เปลี่ยน
- [ ] **Step 2: รันให้ล้ม** `npx vitest run src/features/console` → FAIL
- [ ] **Step 3: implement** MazeMap prop · ใน `Control` หัวการ์ดแผนที่ใส่ `Toggle` label "แสดงผังเขาวงกตจริง" (ซ่อนเมื่อ `sample` หรือไม่มี `console.use`) · world = `mission.world ?? sim.world` · ข้อความ "กำลังโหลดผัง…"/"โหลดผังไม่ได้" ตาม spec · `MissionDetail` แท็บแผนที่ใช้ `m.world` + ข้อความ "ไม่มีผังของสนามนี้ในเครื่องนี้แล้ว" / "ผังมาจากไฟล์สนามปัจจุบัน ถ้าสนามถูกแก้หลังรอบนี้ ผังอาจไม่ตรง"
- [ ] **Step 4: รันผ่าน** `npx vitest run src/features/console src/pages/console` → PASS

---

### Task F3 [ui-builder]: เวลารายตัว

**Files:**
- Modify: `frontend/src/lib/format.js`, `frontend/src/features/console/RobotPicker.jsx`, `frontend/src/pages/console/Control.jsx`, `frontend/src/pages/console/MissionDetail.jsx`
- Test: `frontend/src/lib/format.test.js`, `frontend/src/features/console/RobotPicker.test.jsx`

**Interfaces:**
- Consumes: `mission.goal_elapsed_s`, `robots[].goal_elapsed_s` (api.md)
- Produces: `goalTimeLabel(seconds: number|null) → string|null` (`'ถึงใน ' + fmtDuration(seconds)`) · `RobotPicker({ robots: [{ ns, state, goal, goal_s }], value, onChange, counts, phase })`

- [ ] **Step 1: เทสที่ล้ม**
  - `goalTimeLabel(85.1) === 'ถึงใน 01:25'` · `goalTimeLabel(null) === null`
  - `RobotPicker` phase `recording`: ตัวที่ `goal_s: 85.1` แสดง "ถึงใน 01:25" · ตัวอื่น "ยังไม่ถึง" · การ์ดทุกตัว "ถึงเป้าหมาย 1/2 ตัว"
  - phase `ended`: ตัวที่ไม่ถึง "ไม่ถึงเป้าหมาย" · phase `idle`: ไม่มีทั้งสามข้อความ
- [ ] **Step 2: รันให้ล้ม** `npx vitest run src/lib/format.test.js src/features/console/RobotPicker.test.jsx` → FAIL
- [ ] **Step 3: implement** + `Control` ส่ง `goal_s: mission.goal_elapsed_s?.[ns] ?? null`, `phase={mission.phase}` · `MissionDetail` การ์ดหุ่น: ถึง → Pill "ถึงเป้าหมาย" + `goalTimeLabel(r.goal_elapsed_s)` · ไม่ถึง → Pill เทา "ไม่ถึงเป้าหมาย" · Stat "เวลา" → "เวลารวม"
- [ ] **Step 4: รันผ่าน** คำสั่งเดิม + `npx vitest run src/pages/console` → PASS

---

### Task F4 [ui-builder]: ปุ่ม 4 ปุ่มตามสถานะ + ป๊อปอัปยืนยันทุกปุ่ม + นาฬิกาหยุด

**Files:**
- Create: `frontend/src/features/console/headState.js`, `frontend/src/features/console/headState.test.js`
- Modify: `frontend/src/pages/console/Control.jsx`, `frontend/src/features/console/ResetDialog.jsx`, `frontend/src/lib/format.js` (`END_REASON.finished`)
- Test: `frontend/src/pages/console/Control.test.jsx`, `frontend/src/features/console/ResetDialog.test.jsx`

**Interfaces:**
- Consumes: `mission.finished_at`, `/mission/save`·`/mission/discard` (เงื่อนไขใหม่), `/sim/reset`, `/sim/stop`
- Produces:
  - `headState(sim, mission) → 'preparing'|'running'|'finished'|'handled'|'resetting'|'stopping'|'ended'` (`closed` เป็น state ของหน้า ไม่อยู่ในฟังก์ชันนี้)
  - `headButtons(state, { resetAvailable }) → { end: 'P1'|'P2'|null, save: 'P3'|null, discard: 'P4'|null, reset: 'P5'|'P6'|null }` (null = จาง) ตามตาราง spec ข้อ 5 ทุกช่อง
  - `ResetDialog({ intent = 'reset', phase, attempt, canSave, busy, onCancel, onReset })` · `intent="end"` = P2 · `phase="idle"` = P6 · ป้ายเดิมของ P5 ไม่เปลี่ยน

- [ ] **Step 1: เทสที่ล้ม**
  - `headState.test.js`: 7 สถานะ · `headButtons` ทุกแถว เช่น `running` → `{ end:'P1', save:null, discard:null, reset:'P5' }` · `finished` → `{ end:'P2', save:'P3', discard:'P4', reset:'P5' }` · `handled` → `{ end:'P1', save:null, discard:null, reset:'P6' }` · `stopping` → ทั้งหมด null · `resetAvailable:false` → `reset:null`
  - `ResetDialog.test.jsx`: `intent="end"` ปุ่ม "ทิ้งผลแล้วจบ" ส่ง `{ save:false }` · "บันทึกแล้วจบ" ส่ง `{ save:true, map_name }` · `phase="idle"` title "เริ่มรอบใหม่?" ปุ่ม "รีเซ็ตซิม" ไม่มีช่องชื่อ · เทสเดิมผ่านโดยไม่แก้ assertion
  - `Control.test.jsx` (mock telemetry + `api`):
    - `running` → ปุ่ม 4 ปุ่ม · "บันทึก"/"ทิ้งผล" `disabled` · กดทุกปุ่มที่กดได้ → เปิด dialog และ `api` ยังไม่ถูกเรียก
    - `finished` → `.clock` "02:13" คงที่หลัง `vi.advanceTimersByTime(5000)` · Notice เขียวตาม spec · P3 กดบันทึก → `api('/mission/save')` · ไม่ navigate · toast "บันทึกภารกิจ #57 แล้ว · กด รีเซ็ตซิม เพื่อเริ่มรอบใหม่"
    - `finished` กด "จบภารกิจ" → P2 · "บันทึกแล้วจบ" → `/mission/save` แล้ว `/sim/stop` ตามลำดับ → Gate "ซิมปิดแล้ว" + "บันทึกภารกิจ #57 แล้ว" + ลิงก์ "ดูผลภารกิจ" · save reject → ไม่เรียก `/sim/stop`, toast err, dialog ยังเปิด
    - `handled` กด "รีเซ็ตซิม" → P6 → `/sim/reset` body `{ save:false }` · กด "จบภารกิจ" → P1 ข้อความ "ปิดซิมและหุ่นทุกตัว"
    - `ended` (ซิมปิด) กดบันทึก → navigate ไปหน้ารายละเอียด (เดิม)
- [ ] **Step 2: รันให้ล้ม** `npx vitest run src/features/console/headState.test.js src/features/console/ResetDialog.test.jsx src/pages/console/Control.test.jsx` → FAIL
- [ ] **Step 3: implement** ตาม spec ข้อ 5 และ 9 · ปุ่มเรียง จบภารกิจ · บันทึก · ทิ้งผล · รีเซ็ตซิม (เปลี่ยนชื่อ "รีเซ็ต" → "รีเซ็ตซิม") · ไม่มีปุ่มไหนเรียก API ตรง
- [ ] **Step 4: รันผ่าน** คำสั่งเดิม → PASS

---

### Task F5 [ui-builder]: e2e + ตรวจรวม

**Files:**
- Create: `frontend/e2e/console-run-page.spec.js`
- Modify: `frontend/e2e/console-reset.spec.js` (ชื่อปุ่ม "รีเซ็ต" → "รีเซ็ตซิม" เท่านั้น)

- [ ] **Step 1: เขียน e2e** ตามแบบ `e2e/console-reset.spec.js` (mock `/api/v1/**` และ WS) ครอบ spec ข้อ 11 frontend ข้อ 8 ทุกกรณี · layout fixture 1 รูปต่อชนิด
- [ ] **Step 2: รัน** `cd frontend && npm run test:e2e -- console-run-page console-reset` → PASS ทั้ง desktop และ 360px · ปุ่ม 4 ปุ่มขึ้นบรรทัดใหม่ได้ ไม่ล้นจอที่ 360px
- [ ] **Step 3: ชุดเต็ม** `npm run check` (lint warning ≤ เดิม 17, vitest fail 0, build ผ่าน) · `npm run test:e2e` fail 0

---

### Task Q1 [qa-reviewer] (ส่งด้วย `model: opus`)

**Files:**
- Modify: `backend/test/qa-guest-sweep.test.js` (เพิ่ม `GET /sim/worlds/Map1/layout` ในรายการที่ guest ต้องโดนปฏิเสธ)
- Create (ถ้าพบช่อง): `backend/test/qa-sim-run-page.test.js`

- [ ] ตรวจ Review Focus 5 ข้อ · path traversal (`%2e%2e`, ชื่อยาวมาก, ตัวพิมพ์ต่าง) · race บันทึก/ทิ้งตอนถึงครบ กับ `/sim/reset`, `/sim/stop`, กดซ้ำ · รอบไม่ถูกปิดเมื่อ save ถูกปฏิเสธ
- [ ] ยืนยันไม่มี ROS call/publisher ใหม่ และ audit ไม่มีข้อมูลจากไฟล์ `.sdf`
- [ ] รัน `cd backend && npm test`, `cd frontend && npm run check && npm run test:e2e` แนบตัวเลข
- [ ] ตรวจ UI 360px ด้วยภาพจาก e2e: ปุ่ม 4 ปุ่มบนหัวภารกิจขึ้นบรรทัดใหม่ได้ ไม่ล้น · ปุ่มจางยังอ่านออก
