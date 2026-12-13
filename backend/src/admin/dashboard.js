import { csvLine } from '../csv.js';
import { ACTION_LABELS, IMPORTANT, actionsOf, collapseFailed } from './actions.js';
import { roleKey } from '../auth/permissions.js';
import { getSettings } from '../db/settings.js';
import { addDays, dailyVisitsSince, thaiDay, thaiDayStartIso, trackingSince } from '../db/visits.js';
import { healthItems, systemSnapshot } from '../system/health.js';

const RANGES = { '7d': 7, '30d': 30, all: null };
const HOUR_MS = 3600000;

export const FAILED_LOGIN_ALERT = { window_hours: 24, threshold: 20 };

// Kept for callers that want the important actions with their Thai names; the data lives in actions.js.
export const IMPORTANT_ACTIONS = Object.fromEntries(IMPORTANT.map((action) => [action, ACTION_LABELS[action]]));

export function isRange(value) {
  return Object.hasOwn(RANGES, value);
}

/** Thai-day bounds of the selected range and the one before it (null previous for `all`). */
export async function resolvePeriod(db, range, now = Date.now()) {
  const today = thaiDay(now);
  const days = RANGES[range];
  if (days === null) {
    const oldest = (await db.prepare('SELECT MIN(created_at) AS at FROM users').get()).at;
    return { from: oldest ? thaiDay(oldest) : today, to: today, previous_from: null, previous_to: null };
  }
  const from = addDays(today, -(days - 1));
  return { from, to: today, previous_from: addDays(from, -days), previous_to: addDays(from, -1) };
}

// Timestamp bounds [start, end) of both periods. '' makes "at >= '' AND at < ''" false, so a missing previous period counts nothing.
export function bounds(period, range) {
  return {
    curStart: range === 'all' ? '' : thaiDayStartIso(period.from),
    curEnd: thaiDayStartIso(addDays(period.to, 1)),
    prevStart: period.previous_from ? thaiDayStartIso(period.previous_from) : '',
    prevEnd: period.previous_from ? thaiDayStartIso(period.from) : '',
  };
}

const num = (value) => Number(value ?? 0);

/** Counts over both periods; shared by the dashboard and its CSV so the SQL exists once. */
export async function kpiFor(db, period, range, now = Date.now()) {
  const b = bounds(period, range);
  const last24 = new Date(now - FAILED_LOGIN_ALERT.window_hours * HOUR_MS).toISOString();
  const oldest = range === 'all' ? '' : [b.prevStart, last24].sort()[0]; // earliest audit row any count needs
  const [users, missions, auditRows] = await Promise.all([
    db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN created_at >= ? AND created_at < ? THEN 1 ELSE 0 END), 0) AS cur,
      COALESCE(SUM(CASE WHEN created_at >= ? AND created_at < ? THEN 1 ELSE 0 END), 0) AS prev,
      COALESCE(SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END), 0) AS suspended,
      COALESCE(SUM(CASE WHEN is_owner = 1 AND status != 'deleted' THEN 1 ELSE 0 END), 0) AS owners
      FROM users`).get(b.curStart, b.curEnd, b.prevStart, b.prevEnd),
    db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN started_at >= ? AND started_at < ? THEN 1 ELSE 0 END), 0) AS cur,
      COALESCE(SUM(CASE WHEN started_at >= ? AND started_at < ? AND result = 'ok' THEN 1 ELSE 0 END), 0) AS cur_ok,
      COALESCE(SUM(CASE WHEN started_at >= ? AND started_at < ? THEN 1 ELSE 0 END), 0) AS prev,
      COALESCE(SUM(CASE WHEN started_at >= ? AND started_at < ? AND result = 'ok' THEN 1 ELSE 0 END), 0) AS prev_ok
      FROM missions WHERE deleted_at IS NULL AND started_at >= ?`)
      .get(b.curStart, b.curEnd, b.curStart, b.curEnd, b.prevStart, b.prevEnd, b.prevStart, b.prevEnd, b.prevStart || b.curStart),
    db.prepare(`SELECT action,
      COALESCE(SUM(CASE WHEN at >= ? AND at < ? THEN 1 ELSE 0 END), 0) AS cur,
      COALESCE(SUM(CASE WHEN at >= ? AND at < ? THEN 1 ELSE 0 END), 0) AS prev,
      COALESCE(SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END), 0) AS last24
      FROM audit_log WHERE action = 'auth.failed' AND at >= ? GROUP BY action`)
      .all(b.curStart, b.curEnd, b.prevStart, b.prevEnd, last24, oldest),
  ]);
  const byAction = Object.fromEntries(auditRows.map((r) => [r.action, r]));
  const cur = (action) => num(byAction[action]?.cur);
  const prev = (action) => num(byAction[action]?.prev);
  return {
    b,
    new_members: { current: { count: num(users.cur) }, previous: range === 'all' ? null : { count: num(users.prev) } },
    suspended: num(users.suspended),
    owners: num(users.owners),
    missions: {
      current: { count: num(missions.cur), ok: num(missions.cur_ok) },
      previous: range === 'all' ? null : { count: num(missions.prev), ok: num(missions.prev_ok) },
    },
    failed_logins: { current: cur('auth.failed'), previous: range === 'all' ? null : prev('auth.failed'), last_24h: num(byAction['auth.failed']?.last24), threshold_24h: FAILED_LOGIN_ALERT.threshold },
  };
}

function sumVisits(rows, from, to) {
  const total = { members: 0, trials: 0, trial_signups: 0 };
  for (const row of rows) {
    if (row.day >= from && row.day <= to) for (const key of Object.keys(total)) total[key] += num(row[key]);
  }
  return total;
}

/** Visitor and sign-up totals for both periods from daily_visits rows. */
export function visitorsFrom(rows, period, range) {
  const cur = sumVisits(rows, period.from, period.to);
  const prev = range === 'all' ? null : sumVisits(rows, period.previous_from, period.previous_to);
  const pick = (v, keys) => (v ? Object.fromEntries(keys.map((k) => [k, v[k]])) : null);
  return {
    visitors: { current: pick(cur, ['members', 'trials']), previous: pick(prev, ['members', 'trials']) },
    trial_signups: { current: { count: cur.trial_signups }, previous: prev ? { count: prev.trial_signups } : null },
  };
}

function roleOf(json) {
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && typeof value.role === 'string' ? roleKey({ role: value.role, is_owner: Boolean(value.is_owner) }) : null;
  } catch {
    return null;
  }
}

function buildTodo({ health, snapshot, k, messages, settings }) {
  const status = (key) => health.find((h) => h.key === key);
  const todo = [];
  const backup = status('backup');
  if (backup.status !== 'ok') {
    const text = !snapshot.backup ? 'ยังไม่เคยสำรองข้อมูล' : !snapshot.backup.ok ? 'สำรองข้อมูลรอบล่าสุดล้มเหลว' : 'สำรองข้อมูลล่าสุดเกิน 26 ชม.';
    todo.push({ kind: 'backup', severity: backup.status, text, link: '/admin/backups' });
  }
  const disk = status('disk');
  if (disk.status !== 'ok') todo.push({ kind: 'disk', severity: disk.status, text: `ดิสก์ใกล้เต็ม: ${disk.text}`, link: '/admin/system' });
  if (status('sim').status === 'warn') todo.push({ kind: 'sim_failed', severity: 'warn', text: `ซิมล้มล่าสุด: ${snapshot.sim.error?.code ?? 'UNKNOWN'}`, link: '/admin/system' });
  const failed = k.failed_logins.last_24h;
  if (failed >= FAILED_LOGIN_ALERT.threshold) {
    todo.push({ kind: 'failed_logins', severity: 'bad', count: failed,
      text: `เข้าสู่ระบบไม่สำเร็จ ${failed} ครั้งใน ${FAILED_LOGIN_ALERT.window_hours} ชม. (มากผิดปกติ)`, link: '/admin/audit?action=auth.failed' });
  }
  if (k.suspended) todo.push({ kind: 'suspended', severity: 'warn', count: k.suspended, text: `${k.suspended} บัญชีถูกระงับอยู่`, link: '/admin/users?status=suspended' });
  if (messages) todo.push({ kind: 'messages', severity: 'warn', count: messages, text: `ข้อความติดต่อใหม่ ${messages} ข้อความ`, link: '/admin/messages' });
  if (k.owners < 2) todo.push({ kind: 'owners', severity: 'warn', text: 'มีเจ้าของระบบคนเดียว แนะนำให้มี 2 คน', link: '/admin/users?role=admin' });
  if (settings.maintenance) todo.push({ kind: 'maintenance', severity: 'warn', text: 'เว็บอยู่ในโหมดปิดปรับปรุง', link: '/admin/settings' });
  return todo;
}

const STEP_KEYS = ['build', 'start', 'save', 'goal'];
const ROLE_TH = { member: 'สมาชิก', admin: 'ผู้ดูแล', owner: 'เจ้าของ' };

/** Per-account sim usage in the period (every logged-in account; guests have no actor id). */
export async function simUsageRows(db, b) {
  const [audits, missions] = await Promise.all([
    db.prepare(`SELECT actor_id, action, COUNT(*) AS n, MAX(at) AS last_at FROM audit_log
      WHERE action IN ('sim.build', 'sim.start') AND actor_id IS NOT NULL AND at >= ? AND at < ? GROUP BY actor_id, action`).all(b.curStart, b.curEnd),
    db.prepare(`SELECT user_id, COUNT(*) AS n, COALESCE(SUM(CASE WHEN result = 'ok' THEN 1 ELSE 0 END), 0) AS ok, MAX(started_at) AS last_at
      FROM missions WHERE deleted_at IS NULL AND started_at >= ? AND started_at < ? GROUP BY user_id`).all(b.curStart, b.curEnd),
  ]);
  const people = new Map();
  const entry = (id) => {
    if (!people.has(id)) people.set(id, { user_id: id, builds: 0, starts: 0, saves: 0, goals: 0, last_at: null });
    return people.get(id);
  };
  const touch = (row, at) => { if (at && (!row.last_at || at > row.last_at)) row.last_at = at; };
  for (const r of audits) {
    const row = entry(r.actor_id);
    if (r.action === 'sim.build') row.builds += num(r.n); else row.starts += num(r.n);
    touch(row, r.last_at);
  }
  for (const r of missions) {
    const row = entry(r.user_id);
    row.saves += num(r.n);
    row.goals += num(r.ok);
    touch(row, r.last_at);
  }
  return [...people.values()];
}

/** The four sim-usage steps (people + times) from per-account rows. */
export function simSteps(rows) {
  const fields = { build: 'builds', start: 'starts', save: 'saves', goal: 'goals' };
  return STEP_KEYS.map((key) => ({
    key, people: rows.filter((r) => r[fields[key]] > 0).length, count: rows.reduce((n, r) => n + r[fields[key]], 0),
  }));
}

export async function simUsage(db, b) {
  return { steps: simSteps(await simUsageRows(db, b)) };
}

function roleChangeSummary(row) {
  const name = row.target_name ?? 'ผู้ใช้ที่ลบแล้ว';
  const th = (json) => ROLE_TH[roleOf(json)] ?? 'ไม่ทราบ';
  return `เปลี่ยนบทบาท ${name}: ${th(row.before)} → ${th(row.after)}`;
}

const GROUP_TABS = ['security', 'users', 'system'];
const ACTIVITY_FETCH = 200;
const ACTIVITY_SHOWN = 8;

/** Important activity per tab for the period: raw totals plus up to 8 collapsed rows (no IP leaves this function). */
export async function activityFor(db, b, range) {
  const inList = (actions) => actions.map(() => '?').join(', ');
  const [totals, ...perGroup] = await Promise.all([
    db.prepare(`SELECT action, COUNT(*) AS n FROM audit_log WHERE action IN (${inList(IMPORTANT)}) AND at >= ? AND at < ? GROUP BY action`)
      .all(...IMPORTANT, b.curStart, b.curEnd),
    ...GROUP_TABS.map((group) => db.prepare(`SELECT a.id, a.at, a.action, a.summary, a.ip, a.before, a.after,
      actor.display_name AS actor_name, target.display_name AS target_name
      FROM audit_log a LEFT JOIN users actor ON actor.id = a.actor_id LEFT JOIN users target ON target.id = a.target_id
      WHERE a.action IN (${inList(actionsOf(group))}) AND a.at >= ? AND a.at < ? ORDER BY a.id DESC LIMIT ${ACTIVITY_FETCH}`)
      .all(...actionsOf(group), b.curStart, b.curEnd)),
  ]);
  const byAction = Object.fromEntries(totals.map((r) => [r.action, num(r.n)]));
  const sumOf = (actions) => actions.reduce((n, action) => n + (byAction[action] ?? 0), 0);
  const rowsOf = Object.fromEntries(GROUP_TABS.map((group, i) => [group, perGroup[i]]));
  rowsOf.all = GROUP_TABS.flatMap((group) => rowsOf[group]).sort((x, y) => y.id - x.id).slice(0, ACTIVITY_FETCH);
  const from = range === 'all' ? '' : `&from=${b.curStart}`;
  const tab = (name, actions, key) => ({
    total: sumOf(actions),
    link: `/admin/audit?group=${key}${from}`,
    items: collapseFailed(rowsOf[name].map((r) => (r.action === 'role.change' ? { ...r, summary: roleChangeSummary(r) } : r)))
      .slice(0, ACTIVITY_SHOWN),
  });
  return {
    all: tab('all', IMPORTANT, 'important'),
    ...Object.fromEntries(GROUP_TABS.map((group) => [group, tab(group, actionsOf(group), group)])),
  };
}

export async function dashboard(db, { range = '7d', store, runner, backupDir, now = Date.now() }) {
  const period = await resolvePeriod(db, range, now);
  const b = bounds(period, range);
  const [snapshot, visits, since, k, usage, activity, messages, settings] = await Promise.all([
    systemSnapshot({ db, store, runner, backupDir }),
    dailyVisitsSince(db, period.previous_from ?? ''),
    trackingSince(db),
    kpiFor(db, period, range, now),
    simUsage(db, b),
    activityFor(db, b, range),
    db.prepare("SELECT COUNT(*) AS n FROM contact_messages WHERE status = 'new'").get(),
    getSettings(db),
  ]);
  const health = healthItems(snapshot, { now, dbKind: db.kind });
  const v = visitorsFrom(visits, period, range);
  return {
    range,
    period,
    health,
    todo: buildTodo({ health, snapshot, k, messages: num(messages.n), settings }),
    kpi: { visitors: v.visitors, new_members: k.new_members, missions: k.missions, trial_signups: v.trial_signups },
    tracking_since: since,
    sim_usage: usage,
    failed_logins: k.failed_logins,
    activity,
  };
}

const CSV_MAX_DAYS = 3660;
const STEP_LABELS = ['เตรียมโค้ดหุ่น', 'เปิดซิม', 'บันทึกผล', 'หุ่นถึงเป้าครบ'];

/** Per-day counts keyed by Thai day, grouped in JS from raw timestamps. */
function countByDay(rows, field, test = () => true) {
  const days = new Map();
  for (const row of rows) if (test(row)) days.set(thaiDay(row[field]), (days.get(thaiDay(row[field])) ?? 0) + 1);
  return days;
}

export async function dashboardCsv(db, { range = '7d', now = Date.now() }) {
  const period = await resolvePeriod(db, range, now);
  const k = await kpiFor(db, period, range, now);
  const steps = (await simUsage(db, k.b)).steps;
  const first = [period.from, addDays(period.to, -(CSV_MAX_DAYS - 1))].sort().at(-1);
  const startIso = thaiDayStartIso(first);
  const [visits, users, missions] = await Promise.all([
    dailyVisitsSince(db, range === 'all' ? '' : period.previous_from),
    db.prepare('SELECT created_at FROM users WHERE created_at >= ? AND created_at < ?').all(startIso, k.b.curEnd),
    db.prepare('SELECT started_at, result FROM missions WHERE deleted_at IS NULL AND started_at >= ? AND started_at < ?').all(startIso, k.b.curEnd),
  ]);
  const v = visitorsFrom(visits, period, range);
  const newByDay = countByDay(users, 'created_at');
  const savedByDay = countByDay(missions, 'started_at');
  const okByDay = countByDay(missions, 'started_at', (m) => m.result === 'ok');
  const visitByDay = new Map(visits.map((row) => [row.day, row]));
  const prev = (value) => (range === 'all' ? '' : value);
  const lines = [
    csvLine(['ช่วงเวลา', `${range === 'all' ? 'ทั้งหมด' : period.from} ถึง ${period.to} (เวลาไทย)`]),
    csvLine(['เทียบกับ', range === 'all' ? 'ไม่มี' : `${period.previous_from} ถึง ${period.previous_to}`]),
    '',
    csvLine(['ตัวชี้วัด', 'ช่วงนี้', 'ช่วงก่อน']),
    csvLine(['ครั้งที่สมาชิกเข้าใช้ (นับวันละครั้งต่อคน)', v.visitors.current.members, prev(v.visitors.previous?.members)]),
    csvLine(['ผู้ลองใช้ (guest)', v.visitors.current.trials, prev(v.visitors.previous?.trials)]),
    csvLine(['สมาชิกใหม่', k.new_members.current.count, prev(k.new_members.previous?.count)]),
    csvLine(['ภารกิจที่บันทึก', k.missions.current.count, prev(k.missions.previous?.count)]),
    csvLine(['ภารกิจที่ถึงเป้าหมายครบ', k.missions.current.ok, prev(k.missions.previous?.ok)]),
    csvLine(['ผู้ลองใช้ที่สมัครเป็นสมาชิก', v.trial_signups.current.count, prev(v.trial_signups.previous?.count)]),
    csvLine(['เข้าสู่ระบบไม่สำเร็จ', k.failed_logins.current, prev(k.failed_logins.previous)]),
    '',
    csvLine(['ลำดับการใช้ซิม', 'คน', 'จำนวน']),
    ...steps.map((step, i) => csvLine([STEP_LABELS[i], step.people, step.count])),
    '',
    csvLine(['วันที่', 'สมาชิกที่เข้าใช้', 'ผู้ลองใช้ (guest)', 'ผู้ลองใช้ที่สมัครเป็นสมาชิก', 'สมาชิกใหม่', 'ภารกิจที่บันทึก', 'ภารกิจที่ถึงเป้าหมายครบ']),
  ];
  for (let day = first; day <= period.to; day = addDays(day, 1)) {
    const row = visitByDay.get(day);
    lines.push(csvLine([day, num(row?.members), num(row?.trials), num(row?.trial_signups), newByDay.get(day) ?? 0,
      savedByDay.get(day) ?? 0, okByDay.get(day) ?? 0]));
  }
  return { filename: `dashboard-${range}-${thaiDay(now)}.csv`, body: `${lines.join('\r\n')}\r\n` };
}
