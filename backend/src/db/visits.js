// Per-day visit counters (Thai calendar day, totals only: no IP, user id or token).
export const VISIT_FIELDS = ['members', 'trials', 'trial_signups'];
const DAY_MS = 86400000;
const THAI_OFFSET_MS = 7 * 3600000;

/** Thai calendar day (UTC+7) as YYYY-MM-DD. Accepts ms, a Date or an ISO string. */
export function thaiDay(input = Date.now()) {
  return new Date(new Date(input).getTime() + THAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** The UTC instant (ISO) when a Thai calendar day starts. */
export function thaiDayStartIso(day) {
  return new Date(`${day}T00:00:00+07:00`).toISOString();
}

export function addDays(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export async function bumpDailyVisit(db, field, day = thaiDay()) {
  if (!VISIT_FIELDS.includes(field)) throw new Error('Unknown visit field'); // the field name is interpolated, so it is whitelisted
  await db.prepare(`INSERT INTO daily_visits (day, ${field}) VALUES (?, 1)
    ON CONFLICT (day) DO UPDATE SET ${field} = daily_visits.${field} + 1`).run(day);
}

export function dailyVisitsSince(db, fromDay) {
  return db.prepare('SELECT day, members, trials, trial_signups FROM daily_visits WHERE day >= ? ORDER BY day').all(fromDay);
}

export async function trackingSince(db) {
  return (await db.prepare('SELECT MIN(day) AS day FROM daily_visits').get()).day ?? null;
}
