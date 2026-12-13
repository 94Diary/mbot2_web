const TZ = 'Asia/Bangkok';

export function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('th-TH', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
}

export function fmtTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('th-TH', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function fmtDay(iso) {
  return new Date(iso).toLocaleDateString('th-TH', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function fmtDayShort(iso) {
  return new Date(iso).toLocaleDateString('th-TH', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
}

export function dayKey(iso) {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
}

export function fmtDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function fmtRelative(iso) {
  if (!iso) return 'ไม่เคย';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'เมื่อสักครู่';
  if (diff < 3600) return `${Math.floor(diff / 60)} นาทีที่แล้ว`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ชม. ที่แล้ว`;
  return `${Math.floor(diff / 86400)} วันที่แล้ว`;
}

export const RESULT = {
  ok: { label: 'ครบ', tone: 'go', color: 'var(--go)' },
  part: { label: 'บางตัว', tone: 'warn', color: 'var(--warn)' },
  stop: { label: 'หยุด', tone: 'red', color: 'var(--red-ink)' },
  live: { label: 'กำลังทำ', tone: 'orange', color: 'var(--orange)' },
};

export function resultInfo(key) {
  return RESULT[key] ?? { label: key ?? 'ไม่ทราบ', tone: 'gray', color: 'var(--ink-3)' };
}

/** เทียบช่วงนี้กับช่วงก่อน · null = ไม่ต้องแสดง */
export function fmtDelta(current, previous, than = 'ช่วงก่อน') {
  if (previous == null) return null;
  if (previous === 0) return current === 0 ? 'เท่าเดิม' : `ใหม่ (${than}ไม่มี)`;
  const pct = Math.round(Math.abs((current - previous) / previous) * 100);
  if (current === previous || pct === 0) return 'เท่าเดิม';
  return `${current > previous ? '▲' : '▼'} ${pct}% จาก${than}`;
}

export const LOG_LEVEL = {
  info: { label: 'ข้อมูล', tone: 'gray' },
  ok: { label: 'สำเร็จ', tone: 'go' },
  warn: { label: 'เตือน', tone: 'warn' },
  err: { label: 'ผิดพลาด', tone: 'red' },
};

export const END_REASON = { stopped: 'กดจบภารกิจ', crashed: 'ซิมหยุดเอง', reset: 'กดรีเซ็ต', finished: 'หุ่นถึงเป้าหมายครบ' };

/** "ถึงใน 01:25" · null เมื่อหุ่นยังไม่ถึงเป้าหมาย */
export function goalTimeLabel(seconds) {
  return Number.isFinite(seconds) ? `ถึงใน ${fmtDuration(seconds)}` : null;
}

/** "ทดลองครั้งที่ X · รอบที่ N" · null เมื่อไม่มีเลขครั้งทดลอง (ภารกิจเก่า) */
export function trialLabel(simSession, attempt) {
  if (simSession == null) return null;
  return attempt == null ? `ทดลองครั้งที่ ${simSession}` : `ทดลองครั้งที่ ${simSession} · รอบที่ ${attempt}`;
}
