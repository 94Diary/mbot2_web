import { Link } from 'react-router-dom';

const STATUS = {
  ok: { word: 'ปกติ', color: 'var(--go)', icon: '✓' },
  warn: { word: 'ควรตรวจ', color: 'var(--warn)', icon: '!' },
  bad: { word: 'มีปัญหา', color: 'var(--red-ink)', icon: '✕' },
};
const statusOf = (s) => STATUS[s] ?? STATUS.warn;

/** แถบสุขภาพระบบ 6 จุด · ทั้งแถบเป็นลิงก์ไปหน้าสถานะระบบ */
export function HealthStrip({ items }) {
  const summary = items.map((i) => `${i.label} ${statusOf(i.status).word}`).join(', ');
  return (
    <Link to="/admin/system" className="hstrip" aria-label={`สถานะระบบ: ${summary} · ดูรายละเอียด`}>
      {items.map((i) => {
        const st = statusOf(i.status);
        return (
          <span key={i.key} className="hs-item" title={i.text}>
            <span className="hs-led" style={{ color: st.color }} aria-hidden>{st.icon}</span>
            <span className="hs-name">{i.label}</span>
            <span className="hs-word">{st.word}</span>
          </span>
        );
      })}
    </Link>
  );
}
