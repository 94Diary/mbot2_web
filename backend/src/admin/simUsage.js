// Who used the simulator in the period: one row per account, rolled up in JS (same result on SQLite and Postgres).
import { pageResult } from '../db/index.js';
import { badRequest } from '../http.js';
import { bounds, resolvePeriod, simSteps, simUsageRows } from './dashboard.js';

export const SIM_FILTERS = ['', 'started_no_save', 'saved_no_goal'];
const Q_MAX = 80;
const CHUNK = 500;

const KEEP = {
  '': () => true,
  started_no_save: (row) => row.starts > 0 && row.saves === 0,
  saved_no_goal: (row) => row.saves > 0 && row.goals === 0,
};

async function namesOf(db, ids) {
  const found = new Map();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const rows = await db.prepare(`SELECT id, display_name, avatar_color, status FROM users WHERE id IN (${part.map(() => '?').join(', ')})`).all(...part);
    for (const row of rows) found.set(row.id, row);
  }
  return found;
}

/** `filter` must already be one of SIM_FILTERS; `q` is cut at 80 characters. */
export async function simUsagePeople(db, { range, filter = '', q = '', now = Date.now() }, pager) {
  if (!SIM_FILTERS.includes(filter)) throw badRequest('ตัวกรองไม่ถูกต้อง');
  const period = await resolvePeriod(db, range, now);
  const rows = await simUsageRows(db, bounds(period, range));
  const names = await namesOf(db, rows.map((r) => r.user_id));
  const needle = (typeof q === 'string' ? q : '').slice(0, Q_MAX).trim().toLowerCase();
  const people = rows.filter(KEEP[filter]).map((row) => {
    const user = names.get(row.user_id);
    const live = user && user.status !== 'deleted';
    return { ...row, display_name: live ? user.display_name : null, avatar_color: live ? user.avatar_color : null };
  }).filter((row) => !needle || (row.display_name ?? '').toLowerCase().includes(needle));
  people.sort((x, y) => (y.last_at ?? '').localeCompare(x.last_at ?? '') || x.user_id.localeCompare(y.user_id));
  const items = people.slice(pager.offset, pager.offset + pager.pageSize).map((r) => ({
    user_id: r.user_id, display_name: r.display_name, avatar_color: r.avatar_color,
    builds: r.builds, starts: r.starts, saves: r.saves, goals: r.goals, last_at: r.last_at,
  }));
  return { range, period, steps: simSteps(rows), ...pageResult(items, people.length, pager) };
}
