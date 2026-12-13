import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { fmtDelta, fmtRelative } from '../../lib/format.js';
import { Pill } from '../../ui/index.js';

const TABS = [['all', 'ทั้งหมด'], ['security', 'ความปลอดภัย'], ['users', 'ผู้ใช้'], ['system', 'ระบบ']];
const EMPTY = {
  all: 'ยังไม่มีกิจกรรมสำคัญในช่วงนี้',
  security: 'ไม่มีเรื่องความปลอดภัยในช่วงนี้',
  users: 'ไม่มีความเคลื่อนไหวของผู้ใช้ในช่วงนี้',
  system: 'ไม่มีการเปลี่ยนแปลงระบบในช่วงนี้',
};

/** การ์ด "กิจกรรมสำคัญ" แบบแท็บ · ข้อความทุกแถวมาจาก server เป็นภาษาไทยแล้ว */
export function ActivityCard({ activity, failedLogins, note }) {
  const { can } = useAuth();
  const [tab, setTab] = useState('all');
  const refs = useRef({});
  const group = activity[tab];
  const delta = fmtDelta(failedLogins.current, failedLogins.previous);

  const onKey = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = (TABS.findIndex(([k]) => k === tab) + step + TABS.length) % TABS.length;
    setTab(TABS[at][0]);
    refs.current[TABS[at][0]]?.focus();
  };

  return (
    <section className="card pad col" style={{ gap: 10 }}>
      <div className="col" style={{ gap: 2 }}>
        <h2>กิจกรรมสำคัญ</h2>
        <p className="muted small">เรื่องที่ผู้ดูแลควรรู้ในช่วงเวลาที่เลือก</p>
        {note ? <p className="muted small">{note}</p> : null}
      </div>
      <p className="row wrapr small" style={{ gap: 8 }}>
        <span>เข้าสู่ระบบไม่สำเร็จ {failedLogins.current} ครั้งในช่วงนี้{delta ? ` · ${delta}` : ''}</span>
        {failedLogins.last_24h >= failedLogins.threshold_24h ? <Pill tone="warn">มากผิดปกติใน 24 ชม.</Pill> : null}
      </p>
      <div className="tabs tabs-scroll" role="tablist" aria-label="กลุ่มกิจกรรม" onKeyDown={onKey}>
        {TABS.map(([key, label]) => (
          <button key={key} ref={(el) => { refs.current[key] = el; }} type="button" role="tab" id={`act-tab-${key}`} aria-selected={tab === key}
            aria-controls="act-panel" tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      <div id="act-panel" role="tabpanel" aria-labelledby={`act-tab-${tab}`} className="col" style={{ gap: 8 }}>
        {group.items.length ? group.items.map((a) => (
          <div key={a.id} className="kv" style={{ gap: 8 }}>
            <span style={{ minWidth: 0, flex: 1 }}>
              <div className="one-line" title={a.summary}>{a.summary}</div>
              <div className="small muted one-line">
                {a.actor_name ?? 'ระบบ'} · {a.count > 1 ? `${fmtRelative(a.first_at)} ถึง ${fmtRelative(a.at)}` : fmtRelative(a.at)}
              </div>
            </span>
            <Pill tone={a.failed ? 'warn' : 'gray'}>{a.label}</Pill>
          </div>
        )) : <p className="muted">{EMPTY[tab]}</p>}
      </div>
      {can('audit.view') && group.total > 0 ? <Link to={group.link}>ดูทั้งหมด ({group.total.toLocaleString('en-US')})</Link> : null}
    </section>
  );
}
