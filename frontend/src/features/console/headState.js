// สถานะหัวภารกิจของหน้าควบคุม → ปุ่มที่กดได้ (docs/superpowers/specs/2026-12-13-sim-run-page-design.md ข้อ 5)
// ('closed' = เพิ่งกด "บันทึก/ทิ้งผลแล้วจบ" เป็นสถานะของหน้า ไม่อยู่ในฟังก์ชันนี้)

/** 'preparing' | 'running' | 'finished' | 'handled' | 'resetting' | 'stopping' | 'ended' */
export function headState(sim, mission) {
  switch (sim.state) {
    case 'stopping': return 'stopping';
    case 'resetting': return 'resetting';
    case 'building':
    case 'launching': return 'preparing';
    case 'running':
      if (mission.phase === 'ended' || (mission.phase === 'recording' && mission.finished_at)) return 'finished';
      return mission.phase === 'recording' ? 'running' : 'handled';
    default:
      // ซิมไม่ทำงาน: มีแต่หน้า "ซิมจบ" ที่มีปุ่มให้กด (ข้อมูลตัวอย่างของ guest ก็ไม่มีปุ่ม)
      return mission.phase === 'ended' ? 'ended' : 'stopping';
  }
}

const NONE = { end: null, save: null, discard: null, reset: null };

/**
 * P1–P6 = ป๊อปอัปที่ปุ่มนั้นเปิด · null = ปุ่มจาง (กดไม่ได้)
 * P1 จบภารกิจ · P2 จบภารกิจตอนผลค้าง · P3 บันทึก · P4 ทิ้งผล · P5 รีเซ็ตซิมตอนผลค้าง · P6 รีเซ็ตซิมตอนไม่มีผล
 */
export function headButtons(state, { resetAvailable = true } = {}) {
  const reset = (popup) => (resetAvailable ? popup : null);
  switch (state) {
    case 'preparing':
    case 'resetting': return { ...NONE, end: 'P1' };
    case 'running': return { ...NONE, end: 'P1', reset: reset('P5') };
    case 'finished': return { end: 'P2', save: 'P3', discard: 'P4', reset: reset('P5') };
    case 'handled': return { ...NONE, end: 'P1', reset: reset('P6') };
    case 'ended': return { ...NONE, save: 'P3', discard: 'P4' };
    default: return NONE;
  }
}
