# mBot2 Maze Ops: กติกาทีม

เว็บสอนและแผงควบคุมฝูงหุ่น mBot2 (ROS 2 Humble + Gazebo Fortress บน WSL)
- backend: Express 5, `rclnodejs`, `ws` และ `pg`
- frontend: React 19, Vite, three.js และ CSS tokens
- เอกสารทั้งหมดอยู่ใน `docs/` ให้เริ่มอ่านจาก `docs/README.md` ส่วนสิ่งที่ตกลงกันแล้วอยู่ใน `docs/decisions.md`

## ทีม agent

| agent | ใช้เมื่อ | ห้าม |
|---|---|---|
| `architect` | งานใหม่ทุกชิ้นที่แตะมากกว่า 1 ไฟล์, เปลี่ยน API/ตาราง/โครงโฟลเดอร์ | เขียนโค้ดใน `backend/src`, `frontend/src` |
| `backend-builder` | API, auth, ฐานข้อมูล, business logic, ROS telemetry ใน `backend/` | แก้ `frontend/`, เปลี่ยน contract เอง |
| `ui-builder` | หน้าเว็บ, component, layout, responsive, state, ดีไซน์ใน `frontend/` | แก้ `backend/`, เปลี่ยน contract เอง |
| `qa-reviewer` | หลัง builder ทำเสร็จทุกครั้ง, ก่อน merge, เมื่อเจอบั๊ก | แก้โค้ดใน `src/` (เขียนได้เฉพาะไฟล์เทส) |

### ลำดับงาน
```
คำขอ ─► architect ─► spec + contract ─► ผู้ใช้อนุมัติ
                                         │
                     ┌───────────────────┴───────────────────┐
                     ▼                                       ▼
              backend-builder                           ui-builder      (ทำขนานกันได้ เพราะยึด contract เดียวกัน)
                     └───────────────────┬───────────────────┘
                                         ▼
                                    qa-reviewer ─► FAIL ─► ส่งกลับ builder เจ้าของไฟล์
                                         │
                                        PASS ─► รายงานผู้ใช้ (ผู้ใช้สั่ง commit เอง)
```
- งานเล็กที่อยู่ในไฟล์เดียวและไม่เปลี่ยน contract ข้าม architect ได้ แต่ต้องผ่าน qa-reviewer ทุกครั้ง
- builder ต้องการเปลี่ยน contract → หยุด แล้วรายงานกลับ ให้ architect แก้ spec ก่อน ห้ามเดาหรือแก้เอง
- ส่งงานต่อกันผ่านไฟล์เท่านั้น:
  - spec: `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`
  - plan: `docs/superpowers/plans/YYYY-MM-DD-<topic>.md`
  - contract: `docs/api.md` และ `docs/data-model.md`

## กฎที่ทุก agent ต้องทำตาม

1. **ห้าม commit, push หรือสร้าง branch** จนกว่าผู้ใช้จะสั่งเอง
2. **ความปลอดภัยของหุ่น**
   - backend เริ่มและหยุด launch ที่อยู่ใน whitelist ได้เท่านั้น
   - ห้าม publish `/cmd_vel` หรือคำสั่งมอเตอร์ทุกแบบ
   - ห้ามเอา input ของผู้ใช้ใส่ใน shell string ให้ส่งเป็น argv เท่านั้น
   - ฝ่าฝืนข้อใดข้อหนึ่ง = บั๊กระดับ critical
3. **ความลับ**
   - ห้ามอ่าน แก้ หรือพิมพ์ `backend/.env` และ `DATABASE_URL`
   - ห้ามพิมพ์รหัสผ่านหรือ token ลง log, audit หรือ DOM
   - ห้ามแตะ `backend/data/`, `backend/backups/` และ Supabase จริง เว้นแต่ผู้ใช้สั่ง
4. **Node อยู่ใน WSL**: ใช้ `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"` ก่อนรัน npm หรือ node ห้ามใช้ Node ของ Windows (`/mnt/c/...`) เพราะโหลดไลบรารี ROS ไม่ได้
5. **ห้ามเพิ่ม dependency** โดยไม่ถามก่อน ให้เสนอพร้อมเหตุผลในรายงานแทน
6. **ห้ามเปิดซิมจริง** (Gazebo กิน RAM มาก) เว้นแต่ผู้ใช้สั่ง
7. **ภาษา**
   - UI, เอกสาร และรายงานเขียนเป็นภาษาไทย
   - ชื่อไฟล์, ตัวแปร และ commit message ใช้ภาษาอังกฤษ
8. **ห้ามอ้างว่าผ่านถ้าไม่ได้รันจริง** รายงานต้องแนบคำสั่งที่รันและผลลัพธ์ทุกครั้ง

## โครงโค้ด (ยึดตามนี้ ห้ามสร้างชั้นใหม่โดยไม่ผ่าน architect)

**backend: แยกตาม domain** (`auth/`, `admin/`, `missions/`, `content/`, `sim/`, `console/`, `system/`, `modules/telemetry/`)
- ไหลตามลำดับ route → service → repo
- composition root อยู่ที่ `src/app.js` (`createApp({...})` รับ dependency จากข้างนอก เทสจึงฉีดของปลอมได้)
- ฐานข้อมูลมีสองแบบ
  - SQLite (`node:sqlite`) ใช้กับเทสและเครื่อง dev
  - Postgres/Supabase ใช้เมื่อตั้ง `DATABASE_URL`
- `audit_log` เขียนต่อท้ายได้อย่างเดียว

**frontend: ไล่ชั้นจากล่างขึ้นบน** (import ได้เฉพาะชั้นที่อยู่ต่ำกว่า)
1. `ui/`: base component
2. `features/`: ส่วนที่ผูกกับ domain
3. `pages/`
4. `layouts/`
5. `lib/`: api, auth, telemetry, toast

กติกาเพิ่มเติม:
- ค่าสี, ระยะ และฟอนต์มาจาก `styles/tokens.css` ตาม `docs/design-tokens.md` เท่านั้น
- WebSocket มีตัวเดียวต่อคอนโซล ดูแลใน `lib/telemetry.jsx`

**รูปแบบ API**
- prefix `/api/v1`
- error ตอบเป็น `{ error: { code, message, fields? } }`
- list ตอบเป็น `{ items, total, page, page_size }` โดย `page_size` เลือกได้ 10, 20, 30 หรือ 50
- ตรวจสิทธิ์ที่ server ทุกครั้ง (`docs/roles-permissions.md`)
- `WS /ws/telemetry` ต้องมี session และสิทธิ์ `console.view` ถ้า session หมดจะปิดด้วยรหัส 4401

## คำสั่ง
```bash
cd backend && npm test          # node:test ไม่ต้องใช้ ROS
cd frontend && npm run check    # lint + vitest + build ต้องผ่านทั้งหมด
cd frontend && npm run test:e2e # Playwright (desktop + 360px) mock /api เอง ไม่ต้องมี backend
cd frontend && npm run dev      # http://127.0.0.1:5173 proxy /api,/ws → :8000
```

**เครื่องมือเทสของ frontend**

| เครื่องมือ | ใช้ทำอะไร | ไฟล์ |
|---|---|---|
| ESLint | ตรวจโค้ด | `eslint.config.js` |
| Vitest + Testing Library + jsdom | unit test และ component test | `src/**/*.test.{js,jsx}` |
| Playwright | E2E | `e2e/*.spec.js` |

**หนี้ lint ของโค้ดเดิม**
- มี warning 39 จุด เป็นกฎ react-hooks และ react-refresh ที่ตั้งเป็น `warn` ไว้ใน `eslint.config.js`
- **ห้ามเพิ่ม warning ใหม่** แก้ไฟล์ไหนก็ให้แก้ warning ในไฟล์นั้นไปด้วย
- เมื่อกฎไหนไม่เหลือ warning แล้ว ให้เปลี่ยนกฎนั้นกลับเป็น `error`
