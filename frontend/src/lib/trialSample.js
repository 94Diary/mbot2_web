/**
 * ข้อมูลตัวอย่างแบบนิ่งสำหรับคอนโซลโหมด guest · shape เดียวกับ snapshot จริง
 * (backend/src/missions/mapModel.js › buildMap) ไม่มี random ไม่มี timer ไม่เรียกเซิร์ฟเวอร์
 */
const at = (now, secondsAgo) => new Date(now - secondsAgo * 1000).toISOString();

export function trialSample(now = Date.now()) {
  return {
    health: { ros_node_running: true, team_state_fresh: true, ros_error: null },
    sim: {
      state: 'idle', steps: {}, world: 'mbot2_seed7_maze', robots: 3, headless: false, started_at: null, error: null,
      building_only: false, last_build_at: null, sim_session: null, attempt: null, reset_started_at: null, reset_available: false,
    },
    mission: {
      phase: 'recording', world: 'mbot2_seed7_maze', robot_count: 3, started_at: at(now, 154), ended_at: null,
      started_by: null, result: null, goal_at: {}, analysis: null, sim_session: null, attempt: null,
    },
    map: {
      version: 1, frame: 'world', start: [0, 0], goal: null, goals: [], goal_count: 1, all_goals_found: false,
      junctions: [
        { id: 'J1', at: [0.5, 0], branches: 3, first_by: 'mbot1' },
        { id: 'J2', at: [1, 0], branches: 3, first_by: 'mbot1' },
        { id: 'J3', at: [1, 1], branches: 3, first_by: 'mbot1' },
        { id: 'J4', at: [0.5, 1.5], branches: 3, first_by: 'mbot2' },
        { id: 'J5', at: [2, 1], branches: 3, first_by: 'mbot1' },
      ],
      dead_ends: [
        { junction: null, at: [3, 0.5], by: 'mbot3' },
        { junction: 'J4', at: [0, 1.5], by: 'mbot2' },
      ],
      corners: [],
      open_stubs: [],
      paths: {
        mbot1: [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [1.5, 1], [2, 1], [2, 1.5], [2, 2]],
        mbot2: [[0, 0], [0.5, 0], [0.5, 0.5], [0.5, 1], [0.5, 1.5], [1, 1.5], [1.5, 1.5]],
        mbot3: [[0, 0], [0.5, 0], [1, 0], [1.5, 0], [2, 0], [2.5, 0], [3, 0], [3, 0.5]],
      },
      robots: {
        mbot1: { x: 2, y: 2, heading: 1.5708, state: 'FOLLOW' },
        mbot2: { x: 1.5, y: 1.5, heading: 0, state: 'JUNCTION_SCAN' },
        mbot3: { x: 3, y: 0.5, heading: -1.5708, state: 'REVERSING' },
      },
    },
    logs: [
      { id: 1, at: at(now, 150), ns: 'team', level: 'info', msg: 'เริ่มสำรวจ หุ่น 3 ตัว' },
      { id: 2, at: at(now, 128), ns: 'mbot1', level: 'info', msg: 'เจอทางแยก 3 ทาง' },
      { id: 3, at: at(now, 104), ns: 'mbot2', level: 'info', msg: 'เจอทางแยก 3 ทาง' },
      { id: 4, at: at(now, 83), ns: 'mbot3', level: 'warn', msg: 'เจอทางตัน กำลังถอยกลับ' },
      { id: 5, at: at(now, 61), ns: 'mbot2', level: 'ok', msg: 'สแกนทางแยกเสร็จ เลือกทางไปต่อ' },
      { id: 6, at: at(now, 38), ns: 'mbot2', level: 'warn', msg: 'หลบให้ MBOT-1 ผ่านก่อน' },
      { id: 7, at: at(now, 12), ns: 'mbot1', level: 'info', msg: 'วิ่งตามเส้นต่อ' },
    ],
  };
}
