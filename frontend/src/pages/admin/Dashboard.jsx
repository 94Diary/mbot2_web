import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ActivityCard } from '../../features/admin/ActivityCard.jsx';
import { HealthStrip } from '../../features/admin/HealthStrip.jsx';
import { RANGE_NOTE } from '../../features/admin/labels.js';
import { SimUsageSteps } from '../../features/admin/SimUsageSteps.jsx';
import { VisitsPanel } from '../../features/admin/VisitsPanel.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { fmtDelta } from '../../lib/format.js';
import { useAsync } from '../../lib/useAsync.js';
import { ErrorNotice, Icon, Notice, Pill, Segmented, Skeleton, Stat } from '../../ui/index.js';

const RANGES = [{ value: '7d', label: '7 วัน' }, { value: '30d', label: '30 วัน' }, { value: 'all', label: 'ทั้งหมด' }];
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–');

function Hint({ children, delta, link }) {
  return <>{children}{delta ? <><br />{delta}</> : null}{link ? <><br /><Link to={link.to}>{link.label}</Link></> : null}</>;
}

export function Dashboard() {
  const { can } = useAuth();
  const [range, setRange] = useState('7d');
  const d = useAsync((signal) => api(`/admin/dashboard?range=${range}`, { signal }), range);
  const data = d.data;
  const k = data?.kpi;
  const trialsCur = k?.visitors.current.trials ?? 0;
  // ข้อความช่วงต้องตามข้อมูลที่แสดงอยู่ (data.range) ไม่ใช่ปุ่มที่เพิ่งกด ไม่งั้นเขียนผิดช่วงระหว่างโหลด
  const note = RANGE_NOTE[data?.range ?? range];
  return (
    <>
      <div className="page-head">
        <div className="sp"><h1>Dashboard</h1><p className="sub">ภาพรวมของเว็บ: ระบบทำงานปกติไหม มีอะไรต้องจัดการ และมีคนใช้มากแค่ไหน</p></div>
        <span className="muted small">ดูข้อมูลย้อนหลัง:</span>
        <Segmented label="ช่วงเวลาของหน้านี้" value={range} onChange={setRange} options={RANGES} />
        <a className="btn sm" href={`/api/v1/admin/dashboard/export.csv?range=${range}`} download><Icon name="dl" size={16} />ส่งออก CSV ภาพรวม</a>
      </div>
      <ErrorNotice error={d.error} onRetry={d.reload} />
      {!data ? (
        d.error ? null : <div className="col"><Skeleton height={56} /><div className="grid g4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={110} />)}</div></div>
      ) : (
        <>
          <div className="col" style={{ gap: 6 }}>
            <p className="muted small">สุขภาพระบบ · ตอนนี้</p>
            <HealthStrip items={data.health} />
          </div>
          <section className="card pad col stack-m">
            <div className="col" style={{ gap: 2 }}>
              <h2>ต้องจัดการ</h2>
              <p className="muted small">เรื่องที่ควรดูวันนี้ กดเพื่อไปจัดการ</p>
              <p className="muted small">ตอนนี้</p>
            </div>
            {data.todo.length ? data.todo.map((t) => (
              <Link key={t.kind} to={t.link} className="row" style={{ color: 'var(--ink)', textDecoration: 'none', borderTop: '1px solid var(--line-2)', paddingTop: 10 }}>
                <Icon name="warn" size={18} /><span className="sp">{t.text}</span>
                <Pill tone={t.severity === 'bad' ? 'red' : 'warn'}>{t.severity === 'bad' ? 'เร่งด่วน' : 'ควรตรวจ'}</Pill><Icon name="arrow" size={16} />
              </Link>
            )) : <Notice tone="go">ไม่มีเรื่องค้าง</Notice>}
          </section>
          <div className="col stack-m" style={{ gap: 6 }}>
            <p className="muted small">{note}</p>
            <div className="grid g4">
              <Stat label="ครั้งที่เข้าใช้" value={k.visitors.current.members + trialsCur}
                hint={<Hint delta={fmtDelta(k.visitors.current.members + trialsCur, k.visitors.previous && k.visitors.previous.members + k.visitors.previous.trials)}>สมาชิก {k.visitors.current.members} · guest {trialsCur}<br />นับวันละครั้งต่อคน</Hint>} />
              <Stat label="สมาชิกใหม่" value={k.new_members.current.count}
                hint={<Hint delta={fmtDelta(k.new_members.current.count, k.new_members.previous?.count)} link={can('users.view') ? { to: '/admin/users', label: 'ดูรายชื่อ' } : null} />} />
              <Stat label="ภารกิจ" value={k.missions.current.count}
                hint={<Hint delta={fmtDelta(k.missions.current.count, k.missions.previous?.count)} link={can('data.view') ? { to: '/admin/missions', label: 'ดูภารกิจ' } : null}>สำเร็จ {pct(k.missions.current.ok, k.missions.current.count)}</Hint>} />
              <Stat label="ผู้ลองใช้ที่สมัครเป็นสมาชิก" value={k.trial_signups.current.count}
                hint={<Hint delta={fmtDelta(k.trial_signups.current.count, k.trial_signups.previous?.count)}>{pct(k.trial_signups.current.count, trialsCur)} ของผู้ลองใช้</Hint>} />
            </div>
          </div>
        </>
      )}
      <div className="stack-m"><VisitsPanel /></div>
      {data ? (
        <div className="grid g2 stack-m" style={{ alignItems: 'start' }}>
          <SimUsageSteps steps={data.sim_usage.steps} note={note} link={can('data.view') ? `/admin/sim-usage?range=${data.range}` : null} />
          <ActivityCard activity={data.activity} failedLogins={data.failed_logins} note={note} />
        </div>
      ) : null}
    </>
  );
}
