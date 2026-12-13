import { Link } from 'react-router-dom';
import { SIM_STEPS, stepPct } from './labels.js';

/** 4 ขั้นการใช้ซิม นับเป็นคน · ใช้ทั้ง Dashboard และหน้าการใช้ซิมรายคน · link = ลิงก์ "ดูทั้งหมด" (ไม่ใส่ = ไม่แสดง) */
export function SimUsageSteps({ steps, note, link }) {
  const byKey = Object.fromEntries(steps.map((s) => [s.key, s]));
  const pct = stepPct(steps);
  const empty = steps.every((s) => s.people === 0 && s.count === 0);
  return (
    <section className="card pad col" style={{ gap: 12 }}>
      <div className="row wrapr">
        <div className="sp col" style={{ gap: 2 }}>
          <h2>ลำดับการใช้ซิม</h2>
          {note ? <p className="muted small">{note}</p> : null}
        </div>
        {link ? <Link to={link}>ดูทั้งหมด</Link> : null}
      </div>
      <div className="steps">
        {SIM_STEPS.map((def) => {
          const s = byKey[def.key] ?? { people: 0, count: 0 };
          const p = pct[def.key];
          return (
            <div key={def.key} className="usage-step">
              <strong title={def.hint}>{def.title}</strong>
              <span className="H" style={{ fontSize: 28 }}>{s.people} คน</span>
              <span className="muted small">{s.count} {def.unit}</span>
              <span className="muted small">{def.from ? (p === null ? '–' : `${p}% ของคนที่${def.from.name}`) : ''}</span>
            </div>
          );
        })}
      </div>
      {empty ? <p className="muted">ยังไม่มีใครใช้ซิมในช่วงนี้</p> : null}
    </section>
  );
}
