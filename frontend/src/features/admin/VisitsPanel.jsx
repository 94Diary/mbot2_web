import { useState } from 'react';
import { api } from '../../lib/api.js';
import { fmtDelta } from '../../lib/format.js';
import { useAsync } from '../../lib/useAsync.js';
import { Button, ErrorNotice, Icon, Segmented, Skeleton } from '../../ui/index.js';
import { bucketLabel, windowLabel } from './labels.js';
import { VisitsChart } from './VisitsChart.jsx';

const UNITS = [{ value: 'day', label: 'วัน' }, { value: 'month', label: 'เดือน' }, { value: 'year', label: 'ปี' }];
const ABOUT = {
  day: 'จำนวนคนที่เข้าเว็บในแต่ละวัน (คนเดียวกันในวันเดียวนับครั้งเดียว)',
  month: 'ค่าเฉลี่ยคนเข้าต่อวันของแต่ละเดือน',
  year: 'ค่าเฉลี่ยคนเข้าต่อวันของแต่ละปี',
};
const UP = { day: 'ขึ้นไปดูรายเดือน', month: 'ขึ้นไปดูรายปี' };
const THAN = { day: 'เดือนก่อน', month: 'ปีก่อน' };
const DEFAULT_VIEW = { unit: 'day', at: null };

const thaiToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
const path = (unit, at) => `/admin/dashboard/visits${unit === 'day' && at === null ? '' : `?unit=${unit}${unit === 'year' ? '' : `&at=${at}`}`}`;

/** การ์ด "คนเข้าใช้เว็บ" · มีปุ่มช่วงของตัวเอง ไม่ขึ้นกับปุ่มช่วงเวลาของหน้า */
export function VisitsPanel() {
  const [view, setView] = useState(DEFAULT_VIEW);
  const list = useAsync((signal) => api(path(view.unit, view.at), { signal }), `${view.unit}:${view.at}`);
  const data = list.data;
  const unit = data?.unit ?? view.unit;
  const isDefault = view.unit === 'day' && view.at === null;

  const pickUnit = (next) => {
    const today = thaiToday();
    setView(next === 'day' ? { unit: 'day', at: today.slice(0, 7) } : next === 'month' ? { unit: 'month', at: today.slice(0, 4) } : { unit: 'year', at: null });
  };
  const go = (at) => setView({ unit: view.unit, at });
  const sum = data?.summary;
  const delta = sum?.previous ? fmtDelta(sum.avg_per_day, sum.previous.avg_per_day, THAN[unit]) : null;
  const csv = data ? `/api/v1/admin/dashboard/visits/export.csv?unit=${data.unit}${data.unit === 'year' ? '' : `&at=${data.at}`}` : null;

  return (
    <section className="card pad col" style={{ gap: 12 }}>
      <div className="row wrapr">
        <div className="sp col" style={{ gap: 2 }}>
          <h2>คนเข้าใช้เว็บ</h2>
          <p className="muted small">{ABOUT[unit]}</p>
          <p className="muted small">เลือกช่วงได้ในกราฟ</p>
        </div>
        {csv ? <a className="btn sm" href={csv} download><Icon name="dl" size={16} />ส่งออก CSV กราฟนี้</a> : null}
      </div>
      {data && !data.tracking_since ? <p className="muted">ยังไม่มีข้อมูลคนเข้า ระบบเริ่มนับหลังอัปเดตนี้</p> : (
        <>
          <div className="row wrapr visits-bar">
            <Segmented label="ดูเป็น" value={view.unit} onChange={pickUnit} options={UNITS} />
            <Button size="sm" iconOnly label="ช่วงก่อนหน้า" icon="back" disabled={!data?.prev_at} onClick={() => go(data.prev_at)} />
            <strong aria-live="polite">{data ? windowLabel(data.unit, data.at) : ''}</strong>
            <Button size="sm" iconOnly label="ช่วงถัดไป" icon="arrow" disabled={!data?.next_at} onClick={() => go(data.next_at)} />
            {data?.up ? <Button size="sm" onClick={() => setView({ unit: data.up.unit, at: data.up.at })}>{UP[unit]}</Button> : null}
            {isDefault ? null : <Button size="sm" onClick={() => setView(DEFAULT_VIEW)}>วันนี้</Button>}
          </div>
          <ErrorNotice error={list.error} onRetry={list.reload} />
          {!data ? (list.error ? null : <Skeleton height={180} />) : (
            <>
              <VisitsChart key={`${data.unit}:${data.at}`} data={data} onDrill={(u, at) => setView({ unit: u, at })} />
              {sum.avg_per_day === null ? <p className="muted">ยังไม่มีข้อมูลในช่วงนี้</p> : (
                <p>
                  เฉลี่ย {sum.avg_per_day} คน/วัน
                  {sum.max ? ` · สูงสุด ${unit === 'day' ? `${sum.max.total} คน` : `${sum.max.avg ?? sum.max.total} คน/วัน`} (${bucketLabel(unit, sum.max.key)})` : ''}
                  {delta ? ` · ${delta}` : ''}
                </p>
              )}
              {sum.total === 0 && sum.avg_per_day !== null ? <p className="muted">ยังไม่มีคนเข้าในช่วงนี้</p> : null}
            </>
          )}
        </>
      )}
    </section>
  );
}
