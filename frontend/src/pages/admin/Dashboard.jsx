import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HealthStrip } from '../../features/admin/HealthStrip.jsx';
import { VisitsChart } from '../../features/admin/VisitsChart.jsx';
import { api } from '../../lib/api.js';
import { ROLE_LABEL } from '../../lib/auth.jsx';
import { fmtDelta, fmtRelative } from '../../lib/format.js';
import { useAsync } from '../../lib/useAsync.js';
import { ErrorNotice, Icon, Notice, Pill, Segmented, Skeleton, Stat } from '../../ui/index.js';

const RANGES = [{ value: '7d', label: '7 วัน' }, { value: '30d', label: '30 วัน' }, { value: 'all', label: 'ทั้งหมด' }];
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–');

function Hint({ children, delta }) {
  return <>{children}{delta ? <><br />{delta}</> : null}</>;
}

function Funnel({ f }) {
  const steps = [['Build', f.sim_builds], ['รันซิม', f.sim_starts], ['บันทึก', f.saved], ['ถึงเป้าหมายครบ', f.goal_ok]];
  return (
    <div className="grid g4">
      {steps.map(([name, n], i) => (
        <div key={name}>
          <div className="k">{name}</div>
          <div className="H" style={{ fontSize: 24 }}>{n}</div>
          <div className="muted small">{i === 0 ? '' : `${pct(n, steps[i - 1][1])} ของขั้นก่อน`}</div>
        </div>
      ))}
    </div>
  );
}

export function Dashboard() {
  const [range, setRange] = useState('7d');
  const d = useAsync((signal) => api(`/admin/dashboard?range=${range}`, { signal }), range);
  const data = d.data;
  const k = data?.kpi;
  const delta = (cur, prev) => fmtDelta(cur, prev);
  const trialsCur = k?.visitors.current.trials ?? 0;
  const failed = data?.security.failed_logins;
  return (
    <>
      <div className="page-head">
        <div className="sp"><h1>Dashboard</h1><p className="sub">สุขภาพระบบ ความปลอดภัย และการใช้งาน</p></div>
        <Segmented label="ช่วงเวลา" value={range} onChange={setRange} options={RANGES} />
        <a className="btn sm" href={`/api/v1/admin/dashboard/export.csv?range=${range}`} download><Icon name="dl" size={16} />ส่งออก CSV</a>
      </div>
      <ErrorNotice error={d.error} onRetry={d.reload} />
      {!data ? (
        d.error ? null : <div className="col"><Skeleton height={56} /><div className="grid g4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={110} />)}</div></div>
      ) : (
        <>
          <HealthStrip items={data.health} />
          <section className="card pad col stack-m">
            <h2>ต้องจัดการ</h2>
            {data.todo.length ? data.todo.map((t) => (
              <Link key={t.kind} to={t.link} className="row" style={{ color: 'var(--ink)', textDecoration: 'none', borderTop: '1px solid var(--line-2)', paddingTop: 10 }}>
                <Icon name="warn" size={18} /><span className="sp">{t.text}</span>
                <Pill tone={t.severity === 'bad' ? 'red' : 'warn'}>{t.severity === 'bad' ? 'เร่งด่วน' : 'ควรตรวจ'}</Pill><Icon name="arrow" size={16} />
              </Link>
            )) : <Notice tone="go">ไม่มีเรื่องค้าง</Notice>}
          </section>
          <div className="grid g4 stack-m">
            <Stat label="คนเข้า (รวมรายวัน)" value={k.visitors.current.members + k.visitors.current.trials}
              hint={<Hint delta={delta(k.visitors.current.members + trialsCur, k.visitors.previous && k.visitors.previous.members + k.visitors.previous.trials)}>สมาชิก {k.visitors.current.members} · guest {trialsCur}</Hint>} />
            <Stat label="สมาชิกใหม่" value={k.new_members.current.count}
              hint={<Hint delta={delta(k.new_members.current.count, k.new_members.previous?.count)} />} />
            <Stat label="ภารกิจ" value={k.missions.current.count}
              hint={<Hint delta={delta(k.missions.current.count, k.missions.previous?.count)}>สำเร็จ {pct(k.missions.current.ok, k.missions.current.count)}</Hint>} />
            <Stat label="guest ที่สมัคร" value={k.trial_signups.current.count}
              hint={<Hint delta={delta(k.trial_signups.current.count, k.trial_signups.previous?.count)}>{pct(k.trial_signups.current.count, trialsCur)} ของ guest</Hint>} />
          </div>
          <section className="card pad col stack-m">
            <h2>{range === 'all' ? 'คนเข้าต่อวัน (30 วันล่าสุด)' : 'คนเข้าต่อวัน'}</h2>
            <VisitsChart days={data.per_day} trackingSince={data.tracking_since} />
          </section>
          <section className="card pad col stack-m">
            <h2>ลำดับการใช้ซิม</h2>
            <Funnel f={data.funnel} />
          </section>
          <div className="grid g2 stack-m" style={{ alignItems: 'start' }}>
            <section className="card pad col">
              <h2>ความปลอดภัย</h2>
              <div className="kv"><span>ล็อกอินล้มเหลว</span><strong>{failed.current}</strong></div>
              {delta(failed.current, failed.previous) ? <p className="muted small">{delta(failed.current, failed.previous)}</p> : null}
              <p className="muted small">24 ชม. ล่าสุด {failed.last_24h} (เกณฑ์ {failed.threshold_24h})</p>
              <h2 style={{ marginTop: 8 }}>เปลี่ยนบทบาทล่าสุด</h2>
              {data.security.role_changes.length ? data.security.role_changes.map((r) => (
                <div key={r.id} className="kv"><span>{r.target_name ?? 'ผู้ใช้ที่ลบแล้ว'}: {ROLE_LABEL[r.from_role] ?? 'ไม่ทราบ'} → {ROLE_LABEL[r.to_role] ?? 'ไม่ทราบ'}
                  <div className="small muted">{r.actor_name ?? 'ระบบ'} · {fmtRelative(r.at)}</div></span></div>
              )) : <p className="muted">ยังไม่มีการเปลี่ยนบทบาท</p>}
            </section>
            <section className="card pad col">
              <div className="row"><h2 className="sp">กิจกรรมล่าสุด</h2><Link to="/admin/audit">ดูทั้งหมด</Link></div>
              {data.recent.length ? data.recent.map((a) => (
                <div key={a.id} className="kv"><span>{a.summary}<div className="small muted">{a.actor_name ?? 'ระบบ'} · {fmtRelative(a.at)}</div></span><Pill tone="gray">{a.label}</Pill></div>
              )) : <p className="muted">ยังไม่มีกิจกรรมสำคัญ</p>}
            </section>
          </div>
        </>
      )}
    </>
  );
}
