import { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui/index.js';
import { bucketLabel } from './labels.js';

const DRILL = { month: { unit: 'day', button: 'ดูรายวันของเดือนนี้' }, year: { unit: 'month', button: 'ดูรายเดือนของปีนี้' } };
const NOW_NAME = { day: 'วันนี้', month: 'เดือนนี้', year: 'ปีนี้' };
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
function tick(unit, key) {
  if (unit === 'year') return String(Number(key) + 543);
  if (unit === 'month') return MONTHS[Number(key.slice(5, 7)) - 1];
  return String(Number(key.slice(8, 10)));
}
const SERIES = [['members', 'สมาชิก', 'var(--blue)'], ['trials', 'guest', 'var(--orange)']];

/**
 * แท่งคู่เคียงกัน: สมาชิก (น้ำเงิน) กับ guest (ส้ม) · วัน = จำนวนคนของวันนั้น · เดือน/ปี = ค่าเฉลี่ยต่อวัน
 * แต่ละช่องเป็นปุ่ม · เมาส์คลิก / Enter = เจาะลง · ทัช: แตะครั้งแรกดูค่า แตะซ้ำเจาะลง · ลูกศรซ้าย-ขวาย้ายระหว่างช่อง
 * data = คำตอบของ GET /admin/dashboard/visits · onDrill(unit, at)
 */
export function VisitsChart({ data, onDrill }) {
  const { unit, buckets, tracking_since: since, next_at: nextAt } = data;
  const drill = DRILL[unit];
  const avg = unit !== 'day';
  const val = (b, key) => (avg ? b[`avg_${key}`] ?? 0 : b[key]);
  const max = Math.max(1, ...buckets.map((b) => Math.max(val(b, 'members'), val(b, 'trials'))));
  const live = buckets.map((b, i) => (b.future ? -1 : i)).filter((i) => i >= 0);
  const nowIndex = nextAt === null ? live.at(-1) : -1;
  const [active, setActive] = useState(live.at(-1) ?? 0);
  const [picked, setPicked] = useState(null); // เลือกด้วยการกด/แตะ: แท่งอื่นจาง
  const [hover, setHover] = useState(null); // ชี้/โฟกัส: แค่แสดงตัวเลข
  const [armed, setArmed] = useState(null); // ทัช: ช่องที่แตะไปแล้วหนึ่งครั้ง
  const [spot, setSpot] = useState(null); // legend: สีที่เน้น
  const refs = useRef({});
  const scroller = useRef(null);
  const pointer = useRef('mouse');

  // จอแคบ (วัน): กราฟเลื่อนแนวนอนได้ · เปิดมาเลื่อนไปที่ช่องปัจจุบัน
  useEffect(() => {
    const box = scroller.current;
    const el = refs.current[active];
    if (box && el && box.scrollWidth > box.clientWidth) box.scrollLeft = el.offsetLeft - box.clientWidth / 2 + el.offsetWidth / 2;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // กดที่ไหนก็ได้ที่ไม่ใช่แท่ง (ที่ว่าง หัวการ์ด บรรทัดสรุป) = ยกเลิกการเลือก
  useEffect(() => {
    const away = (e) => { if (!e.target.closest?.('.vbar, .chart-detail button, .legend-btn')) { setPicked(null); setArmed(null); } };
    document.addEventListener('click', away);
    return () => document.removeEventListener('click', away);
  }, []);

  const nameOf = (b) => bucketLabel(unit, b.key);
  const detail = (b) => {
    if (b.before_tracking) return `${nameOf(b)} · ยังไม่เริ่มนับ`;
    if (avg) return `${nameOf(b)} · เฉลี่ยวันละ สมาชิก ${val(b, 'members')} · guest ${val(b, 'trials')} คน`;
    return `${nameOf(b)} · สมาชิก ${b.members} · guest ${b.trials} · รวม ${b.members + b.trials} คน`;
  };
  const aria = (b) => (b.before_tracking ? `${nameOf(b)}: ยังไม่เริ่มนับ`
    : avg ? `${nameOf(b)}: เฉลี่ยวันละ สมาชิก ${val(b, 'members')} คน, guest ${val(b, 'trials')} คน`
      : `${nameOf(b)}: สมาชิก ${b.members} คน, guest ${b.trials} คน, รวม ${b.members + b.trials} คน`);
  const open = (b) => { if (drill && !b.before_tracking) onDrill(drill.unit, b.key); };

  const click = (b, i) => {
    setActive(i);
    setHover(b.key);
    if (picked === b.key && !drill) { setPicked(null); setArmed(null); pointer.current = 'mouse'; return; }
    const touch = pointer.current === 'touch' || pointer.current === 'pen';
    pointer.current = 'mouse';
    setPicked(b.key);
    if (touch && armed !== b.key) { setArmed(b.key); return; }
    setArmed(null);
    open(b);
  };
  const move = (event, i) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setPicked(buckets[i].key); setHover(buckets[i].key); open(buckets[i]); return; }
    if (event.key === 'Escape') { setPicked(null); setArmed(null); return; }
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = live.indexOf(i) + step;
    if (at < 0 || at >= live.length) return;
    setActive(live[at]);
    refs.current[live[at]]?.focus();
  };

  const shown = buckets.find((b) => b.key === hover);
    return (
    <div className="col" style={{ gap: 6 }}>
      {since ? <span className="muted small">เริ่มนับ {bucketLabel('day', since)}</span> : null}
      <div className="chart-scroll" ref={scroller}>
        <div className="chart-wrap" style={{ '--n': buckets.length }} data-unit={unit}>
          <div className="chart" role="group" aria-label="กราฟคนเข้าใช้เว็บ">
            {buckets.map((b, i) => {
              const label = (
                <>
                  <span className="tick-n">{tick(unit, b.key)}</span>
                  <span className="tick-now">{i === nowIndex ? NOW_NAME[unit] : ''}</span>
                </>
              );
              if (b.future) return <div key={b.key} className={`vbar future`} aria-hidden><span className="bars" />{label}</div>;
              const dim = picked !== null && picked !== b.key;
              return (
                <button key={b.key} type="button" ref={(el) => { refs.current[i] = el; }}
                  className={`vbar${i === nowIndex ? ' now' : ''}`}
                  tabIndex={i === active ? 0 : -1} aria-label={aria(b)} aria-pressed={picked === b.key}
                  onPointerDown={(e) => { pointer.current = e.pointerType; }}
                  onMouseEnter={() => setHover(b.key)} onFocus={() => setHover(b.key)}
                  onClick={() => click(b, i)} onKeyDown={(e) => move(e, i)}>
                  <span className="bars" style={{ opacity: dim ? 0.35 : 1 }}>
                    {b.before_tracking || SERIES.every(([key]) => !(val(b, key) > 0)) ? null : SERIES.map(([key, , color]) => (
                      <span key={key} className="vb" style={{ height: val(b, key) > 0 ? `${Math.max(2, (val(b, key) / max) * 100)}%` : 0, background: color, opacity: spot && spot !== key ? 0.25 : 1 }} />
                    ))}
                  </span>
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="chart-detail row wrapr" role="status">
        <span>{shown ? detail(shown) : 'ชี้หรือแตะแท่งเพื่อดูตัวเลข'}</span>
        {shown && drill && !shown.before_tracking ? <Button size="sm" onClick={() => open(shown)}>{drill.button}</Button> : null}
      </div>
      <div className="legend">
        {SERIES.map(([key, label, color]) => (
          <button key={key} type="button" className="legend-btn" aria-pressed={spot === key} onClick={() => setSpot(spot === key ? null : key)}>
            <span className="dot" style={{ color }} /> {label}
          </button>
        ))}
        {nowIndex >= 0 ? <span>ตัวเลขสีส้ม = {NOW_NAME[unit]}</span> : null}
      </div>
    </div>
  );
}
