// Drill-down visitor chart: daily_visits rolled up by day / month / year in JS (same result on SQLite and Postgres).
import { csvLine } from '../csv.js';
import { badRequest } from '../http.js';
import { addDays, dailyVisitsSince, thaiDay, trackingSince } from '../db/visits.js';

const MIN_YEAR = 2020;
const invalid = () => badRequest('ช่วงเวลาไม่ถูกต้อง');
const pad = (n) => String(n).padStart(2, '0');
const addMonths = (at, n) => {
  const index = Number(at.slice(0, 4)) * 12 + (Number(at.slice(5, 7)) - 1) + n;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
};
const monthEnd = (at) => addDays(`${addMonths(at, 1)}-01`, -1);

/** Query -> `{ unit, at }` (defaults to this Thai month) or a 400. `at` is null for `year`. */
export function parseVisitsQuery(query, now = Date.now()) {
  const unit = query.unit ?? 'day';
  const today = thaiDay(now);
  if (!['day', 'month', 'year'].includes(unit)) throw invalid();
  if (unit === 'year') return { unit, at: null };
  let at = query.at;
  if (at === undefined) at = unit === 'day' ? today.slice(0, 7) : today.slice(0, 4);
  const pattern = unit === 'day' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/;
  if (typeof at !== 'string' || !pattern.test(at)) throw invalid();
  if (Number(at.slice(0, 4)) < MIN_YEAR || at > today.slice(0, at.length)) throw invalid();
  return { unit, at };
}

/** Buckets of one window: [{ key, first, last }] with the first and last Thai day of each. */
function windowBuckets(unit, at, firstYear, lastYear) {
  if (unit === 'day') {
    const last = monthEnd(at);
    const days = Number(last.slice(8, 10));
    return Array.from({ length: days }, (_, i) => {
      const key = `${at}-${pad(i + 1)}`;
      return { key, first: key, last: key };
    });
  }
  if (unit === 'month') {
    return Array.from({ length: 12 }, (_, i) => {
      const key = `${at}-${pad(i + 1)}`;
      return { key, first: `${key}-01`, last: monthEnd(key) };
    });
  }
  return Array.from({ length: lastYear - firstYear + 1 }, (_, i) => {
    const key = String(firstYear + i);
    return { key, first: `${key}-01-01`, last: `${key}-12-31` };
  });
}

const span = (buckets) => ({ first: buckets[0].first, last: buckets.at(-1).last });
const prevAt = (unit, at) => (unit === 'day' ? addMonths(at, -1) : String(Number(at) - 1));
const nextAt = (unit, at) => (unit === 'day' ? addMonths(at, 1) : String(Number(at) + 1));

function countedDays(first, last, since, today) {
  if (!since) return 0;
  const from = first > since ? first : since;
  const to = last < today ? last : today;
  return from > to ? 0 : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

const round2 = (value) => Math.round(value * 100) / 100;

export async function visitsView(db, { unit = 'day', at, now = Date.now() }) {
  const today = thaiDay(now);
  if (unit === 'day') at ??= today.slice(0, 7);
  else if (unit === 'month') at ??= today.slice(0, 4);
  const since = await trackingSince(db);
  const todayYear = Number(today.slice(0, 4));
  const buckets = windowBuckets(unit, at, since ? Math.min(Number(since.slice(0, 4)), todayYear) : todayYear, todayYear);
  const { first, last } = span(buckets);
  const paged = unit !== 'year';
  const prev = paged ? span(windowBuckets(unit, prevAt(unit, at))) : null;
  const rows = await dailyVisitsSince(db, (prev ?? { first }).first);
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const sum = (from, to) => {
    let members = 0;
    let trials = 0;
    for (let day = from; day <= to; day = addDays(day, 1)) {
      const row = byDay.get(day);
      members += Number(row?.members ?? 0);
      trials += Number(row?.trials ?? 0);
    }
    return { members, trials };
  };
  const out = buckets.map((b) => {
    const totals = b.first > today ? { members: 0, trials: 0 } : sum(b.first, b.last < today ? b.last : today);
    const days = countedDays(b.first, b.last, since, today);
    return {
      key: b.key, members: totals.members, trials: totals.trials,
      counted_days: days,
      avg_members: days > 0 ? round2(totals.members / days) : null,
      avg_trials: days > 0 ? round2(totals.trials / days) : null,
      weekend: unit === 'day' && [0, 6].includes(new Date(`${b.key}T00:00:00Z`).getUTCDay()),
      before_tracking: !since || b.last < since,
      future: b.first > today,
    };
  });
  const total = out.reduce((n, b) => n + b.members + b.trials, 0);
  const counted = countedDays(first, last, since, today);
  // Day view: busiest day by total. Month/year: busiest bucket by average per counted day (a part-counted month stays comparable).
  const byAverage = unit !== 'day';
  let max = null;
  let best = 0;
  for (const b of out) {
    const t = b.members + b.trials;
    const score = byAverage ? (b.counted_days > 0 ? t / b.counted_days : 0) : t;
    if (t > 0 && score > best) {
      best = score;
      max = byAverage ? { key: b.key, total: t, avg: round2(score) } : { key: b.key, total: t };
    }
  }
  const prevLive = Boolean(prev && since && prev.last >= since);
  let previous = null;
  if (prevLive) {
    const t = sum(prev.first, prev.last);
    const days = countedDays(prev.first, prev.last, since, today);
    previous = { at: prevAt(unit, at), total: t.members + t.trials, avg_per_day: days > 0 ? round2((t.members + t.trials) / days) : null };
  }
  return {
    unit,
    at: unit === 'year' ? null : at,
    tracking_since: since,
    prev_at: prevLive ? prevAt(unit, at) : null,
    next_at: paged && last < today ? nextAt(unit, at) : null,
    up: unit === 'day' ? { unit: 'month', at: at.slice(0, 4) } : unit === 'month' ? { unit: 'year', at: null } : null,
    buckets: out,
    summary: { total, counted_days: counted, avg_per_day: counted > 0 ? round2(total / counted) : null, max, previous },
  };
}

export async function visitsCsv(db, { unit, at, now = Date.now() }) {
  const view = await visitsView(db, { unit, at, now });
  const title = unit === 'day' ? `รายวันของเดือน ${view.at}` : unit === 'month' ? `รายเดือนของปี ${view.at}` : 'รายปี';
  const lines = [csvLine(['มุมมอง', title])];
  const averaged = unit !== 'day';
  if (averaged) lines.push(csvLine(['หมายเหตุ', 'รายเดือนและรายปีแสดงค่าเฉลี่ยต่อวัน']));
  lines.push('', csvLine(averaged
    ? ['ช่วง', 'สมาชิกเฉลี่ยต่อวัน', 'guest เฉลี่ยต่อวัน', 'รวมเฉลี่ยต่อวัน', 'จำนวนวันที่นับ'] : ['ช่วง', 'สมาชิก', 'guest', 'รวม']));
  for (const b of view.buckets) {
    if (b.future) continue;
    if (b.before_tracking) lines.push(csvLine(averaged ? [b.key, '', '', '', ''] : [b.key, '', '', '']));
    else if (averaged) {
      lines.push(csvLine([b.key, b.avg_members, b.avg_trials, b.counted_days > 0 ? round2((b.members + b.trials) / b.counted_days) : null, b.counted_days]));
    } else lines.push(csvLine([b.key, b.members, b.trials, b.members + b.trials]));
  }
  return { filename: `visits-${unit}-${view.at ?? 'all'}.csv`, body: `${lines.join('\r\n')}\r\n` };
}
