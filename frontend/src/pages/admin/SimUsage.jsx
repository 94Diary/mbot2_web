import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RANGE_NOTE } from '../../features/admin/labels.js';
import { SimUsageSteps } from '../../features/admin/SimUsageSteps.jsx';
import { api, query } from '../../lib/api.js';
import { fmtDateTime, fmtRelative } from '../../lib/format.js';
import { useDebounced, useListParams } from '../../lib/listParams.js';
import { useAsync } from '../../lib/useAsync.js';
import { Button, EmptyState, ErrorNotice, Pager, SearchBox, Segmented, Select, Skeleton } from '../../ui/index.js';

const RANGES = [{ value: '7d', label: '7 วัน' }, { value: '30d', label: '30 วัน' }, { value: 'all', label: 'ทั้งหมด' }];
const FILTERS = [
  { value: '', label: 'ทุกคน' },
  { value: 'started_no_save', label: 'เปิดซิมแล้วแต่ยังไม่บันทึก' },
  { value: 'saved_no_goal', label: 'บันทึกแล้วแต่ยังไม่ถึงเป้าครบ' },
];

const Num = ({ n }) => <td className={n ? '' : 'muted'}>{n}</td>;

/** การใช้ซิมรายคน · ซิม (สนามจำลอง) คือที่ให้หุ่นวิ่งทดลอง · ดูว่าแต่ละคนไปถึงขั้นไหน เพื่อช่วยคนที่ติดอยู่ */
export function SimUsage() {
  const [p, update] = useListParams({ range: '7d', filter: '', q: '', page: 1, page_size: 20 });
  const [search, setSearch] = useState(p.q);
  const q = useDebounced(search);
  useEffect(() => { if (q !== p.q) update({ q }); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useAsync((signal) => api(`/admin/sim-usage${query(p)}`, { signal }), JSON.stringify(p));
  const data = list.data;
  const filtered = Boolean(p.filter || p.q);
  return (
    <>
      <div className="page-head">
        <div className="sp">
          <Button size="sm" to="/admin" icon="back">กลับไปภาพรวม</Button>
          <h1 style={{ marginTop: 8 }}>การใช้ซิมรายคน</h1>
          <p className="sub">ซิม (สนามจำลอง) คือที่ให้หุ่นวิ่งทดลอง · ดูว่าแต่ละคนไปถึงขั้นไหน เพื่อช่วยคนที่ติดอยู่</p>
        </div>
        <Segmented label="ช่วงเวลา" value={p.range} onChange={(range) => update({ range })} options={RANGES} />
      </div>
      <ErrorNotice error={list.error} onRetry={list.reload} />
      {data ? <SimUsageSteps steps={data.steps} note={RANGE_NOTE[p.range]} /> : null}
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="ค้นหาชื่อ" />
        <div style={{ minWidth: 240 }}><Select label={null} aria-label="แสดงเฉพาะ" value={p.filter} onChange={(e) => update({ filter: e.target.value })} options={FILTERS} /></div>
      </div>
      <section className="card">
        {!data ? (list.error ? null : <div className="col" style={{ padding: 16 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={40} />)}</div>) : !data.total ? (
          <EmptyState icon="bot" title={filtered ? 'ไม่พบรายชื่อที่ตรงกับตัวกรอง' : 'ยังไม่มีใครใช้ซิมในช่วงนี้'}>
            {filtered ? 'ลองเปลี่ยนตัวกรองหรือช่วงเวลา' : 'เมื่อมีคนเปิดซิม ชื่อจะขึ้นที่นี่'}
          </EmptyState>
        ) : (
          <div className="tscroll">
            <table className="t">
              <thead><tr><th>ชื่อ</th><th>เตรียมโค้ด (ครั้ง)</th><th>เปิดซิม (ครั้ง)</th><th>บันทึก (ภารกิจ)</th><th>ถึงเป้า (ภารกิจ)</th><th>ล่าสุด</th></tr></thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.user_id}>
                    <td>
                      {u.display_name === null ? <span className="muted">ผู้ใช้ที่ลบแล้ว</span> : (
                        <span className="col" style={{ gap: 2 }}>
                          <strong>{u.display_name}</strong>
                          <Link className="small" to={`/admin/missions?user=${u.user_id}`}>ดูภารกิจ</Link>
                        </span>
                      )}
                    </td>
                    <Num n={u.builds} /><Num n={u.starts} /><Num n={u.saves} /><Num n={u.goals} />
                    <td title={fmtDateTime(u.last_at)} style={{ whiteSpace: 'nowrap' }}>{fmtRelative(u.last_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {data ? <Pager page={Number(p.page)} pageSize={Number(p.page_size)} total={data.total} onChange={({ page, pageSize }) => update({ page, page_size: pageSize }, false)} /> : null}
    </>
  );
}
