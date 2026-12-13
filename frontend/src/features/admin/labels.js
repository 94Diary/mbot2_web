// ข้อความภาษาไทยของ dashboard ที่ใช้ซ้ำหลายหน้า (spec dashboard รอบ 2 ข้อ 6)
const TZ = 'Asia/Bangkok';
const at = (iso) => new Date(`${iso}T12:00:00+07:00`);

export const SIM_STEPS = [
  { key: 'build', title: 'เตรียมโค้ดหุ่น', hint: 'กด Build ก่อนเปิดซิม (ข้ามได้ถ้าไม่ได้แก้โค้ด)', unit: 'ครั้ง', from: null },
  { key: 'start', title: 'เปิดซิม', hint: 'เปิดสนามจำลองให้หุ่นวิ่ง', unit: 'ครั้ง', from: null },
  { key: 'save', title: 'บันทึกผล', hint: 'บันทึกภารกิจขึ้นเว็บ', unit: 'ภารกิจ', from: { key: 'start', name: 'เปิดซิม' } },
  { key: 'goal', title: 'หุ่นถึงเป้าครบ', hint: 'ภารกิจที่หุ่นไปถึงทุกเป้าหมาย', unit: 'ภารกิจ', from: { key: 'save', name: 'บันทึกผล' } },
];

/** % ของคนที่ไปต่อ (ปัดลง ไม่เกิน 100) · ตัวหาร 0 = null */
export function stepPct(steps) {
  const people = Object.fromEntries(steps.map((s) => [s.key, s.people]));
  const pct = (part, whole) => (whole > 0 ? Math.min(100, Math.floor((part / whole) * 100)) : null);
  return { save: pct(people.save, people.start), goal: pct(people.goal, people.save) };
}

export function bucketLabel(unit, key) {
  if (unit === 'year') return `ปี ${Number(key) + 543}`;
  if (unit === 'month') return at(`${key}-01`).toLocaleDateString('th-TH', { timeZone: TZ, month: 'long', year: 'numeric' });
  return at(key).toLocaleDateString('th-TH', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
}

export function windowLabel(unit, atKey) {
  if (unit === 'year') return 'ทุกปี';
  if (unit === 'month') return `ปี ${Number(atKey) + 543}`;
  return bucketLabel('month', atKey);
}

export const RANGE_NOTE = { '7d': 'ใน 7 วันที่ผ่านมา', '30d': 'ใน 30 วันที่ผ่านมา', all: 'ทั้งหมดตั้งแต่เริ่มเก็บข้อมูล' };
