/** แท่งซ้อนคนเข้าต่อวัน: สมาชิก (ล่าง) + guest (บน) */
import { fmtDay } from '../../lib/format.js';
export function VisitsChart({ days, trackingSince }) {
  if (!trackingSince) return <p className="muted">ยังไม่มีข้อมูลคนเข้า เริ่มนับหลังอัปเดตนี้</p>;
  const total = (d) => d.members + d.trials;
  const max = Math.max(1, ...days.map(total));
  return (
    <div>
      <div className="chart" role="img" aria-label={`คนเข้าต่อวัน ${days.length} วันล่าสุด สูงสุด ${max} คน`}>
        {days.map((d) => (
          <div key={d.day} className="vbar" title={`${d.day}: สมาชิก ${d.members} · guest ${d.trials}`}
            style={{ height: `${Math.max(2, (total(d) / max) * 100)}%`, opacity: total(d) ? 1 : 0.25 }}>
            {d.trials ? <div className="vt" style={{ flexGrow: d.trials }} /> : null}
            {d.members ? <div className="vm" style={{ flexGrow: d.members }} /> : null}
          </div>
        ))}
      </div>
      <div className="row muted small" style={{ marginTop: 6 }}>
        <span>{days[0]?.day}</span><span className="sp" /><span>{days.at(-1)?.day}</span>
      </div>
      <div className="legend" style={{ marginTop: 6 }}>
        <span><span className="dot" style={{ color: 'var(--blue)' }} /> สมาชิก</span>
        <span><span className="dot" style={{ color: 'var(--orange)' }} /> guest</span>
        <span>เริ่มนับ {fmtDay(trackingSince)}</span>
      </div>
    </div>
  );
}
