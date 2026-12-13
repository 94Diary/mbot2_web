import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseVisitsQuery, visitsCsv, visitsView } from '../src/admin/visits.js';
import { openDb } from '../src/db/index.js';
import { thaiDay } from '../src/db/visits.js';
import { ORIGIN, client, loggedIn, makeUser, startTestApp } from './helpers.js';

const NOW = Date.parse('2026-12-13T05:00:00Z'); // Sunday 2026-12-13 in Thailand
const seed = (db, rows) => {
  for (const [day, members, trials = 0, signups = 0] of rows) {
    db.prepare('INSERT INTO daily_visits (day, members, trials, trial_signups) VALUES (?, ?, ?, ?)').run(day, members, trials, signups);
  }
};
const view = (db, unit, at) => visitsView(db, { unit, at, now: NOW });

test('default view is the current month by day', async () => {
  const db = openDb();
  seed(db, [['2026-12-05', 10, 2], ['2026-12-06', 14, 3], ['2026-12-07', 20, 1]]);
  const v = await view(db, undefined, undefined);
  assert.equal(v.unit, 'day');
  assert.equal(v.at, '2026-12');
  assert.equal(v.buckets.length, 31);
  assert.equal(v.next_at, null);
  assert.deepEqual(v.up, { unit: 'month', at: '2026' });
  assert.equal(v.tracking_since, '2026-12-05');
  const by = Object.fromEntries(v.buckets.map((b) => [b.key, b]));
  assert.equal(by['2026-12-05'].weekend, true); // Saturday
  assert.equal(by['2026-12-06'].weekend, true); // Sunday
  assert.equal(by['2026-12-07'].weekend, false);
  assert.deepEqual([by['2026-12-06'].members, by['2026-12-06'].trials], [14, 3]);
  assert.ok(Object.keys(by).slice(0, 4).every((k) => by[k].before_tracking));
  assert.equal(by['2026-12-05'].before_tracking, false);
  assert.equal(by['2026-12-13'].future, false);
  assert.ok(Object.keys(by).slice(13).every((k) => by[k].future));
  assert.equal(v.summary.counted_days, 9);
  assert.equal(v.summary.total, 50);
  assert.equal(v.summary.avg_per_day, 5.56);
  assert.deepEqual(v.summary.max, { key: '2026-12-07', total: 21 });
  assert.equal(v.summary.previous, null); // November is entirely before tracking
  assert.equal(v.prev_at, null);
});

test('previous month uses its own counted days', async () => {
  const db = openDb();
  seed(db, [['2026-11-20', 30], ['2026-11-21', 10], ['2026-12-02', 5]]);
  const v = await view(db, 'day', '2026-12');
  assert.equal(v.prev_at, '2026-11');
  assert.deepEqual(v.summary.previous, { at: '2026-11', total: 40, avg_per_day: 3.64 }); // 11 counted days (20..30)
});

test('month view: 12 buckets, sums per month, no weekend', async () => {
  const db = openDb();
  seed(db, [['2026-01-31', 3, 1], ['2026-02-01', 4], ['2026-02-10', 6, 2], ['2026-12-13', 7]]);
  const v = await view(db, 'month', '2026');
  assert.deepEqual(v.buckets.map((b) => b.key), Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`));
  assert.deepEqual([v.buckets[0].members, v.buckets[0].trials], [3, 1]);
  assert.deepEqual([v.buckets[1].members, v.buckets[1].trials], [10, 2]);
  assert.ok(v.buckets.every((b) => b.weekend === false));
  assert.deepEqual(v.up, { unit: 'year', at: null });
  assert.equal(v.prev_at, null);
  assert.equal(v.next_at, null);
  assert.equal(v.tracking_since, '2026-01-31');
  assert.equal(v.buckets[0].before_tracking, false);
  assert.equal(v.summary.max.key, '2026-01'); // Jan counts one day (4/day), Feb counts 28 days (0.4/day)
  assert.equal(v.summary.max.avg, 4);
});

test('month buckets average over counted days only', async () => {
  const db = openDb();
  seed(db, [['2026-10-20', 10, 2], ['2026-10-21', 20, 4], ['2026-12-01', 30, 3]]);
  const v = await view(db, 'month', '2026');
  const by = Object.fromEntries(v.buckets.map((b) => [b.key, b]));
  // tracking starts 2026-10-20: October counts 12 days (20..31)
  assert.equal(by['2026-10'].counted_days, 12);
  assert.deepEqual([by['2026-10'].avg_members, by['2026-10'].avg_trials], [2.5, 0.5]);
  assert.equal(by['2026-11'].counted_days, 30);
  assert.deepEqual([by['2026-11'].avg_members, by['2026-11'].avg_trials], [0, 0]);
  // December counts 13 days (1..13), not 31
  assert.equal(by['2026-12'].counted_days, 13);
  assert.equal(by['2026-12'].avg_members, 2.31);
  assert.equal(by['2026-12'].avg_trials, 0.23);
  // before tracking and future: no days, null averages
  for (const key of ['2026-01', '2026-09']) assert.deepEqual([by[key].counted_days, by[key].avg_members, by[key].avg_trials], [0, null, null]);
  assert.equal(by['2026-12'].members, 30); // totals stay
  assert.deepEqual(v.summary.max, { key: '2026-10', total: 36, avg: 3 });
  const dec = (await view(db, 'day', '2026-12')).buckets;
  assert.deepEqual([dec[0].counted_days, dec[0].avg_members, dec[0].avg_trials], [1, 30, 3]);
  assert.deepEqual([dec[20].counted_days, dec[20].avg_members], [0, null]); // future day
});

test('year buckets average over counted days; zero counted days gives null', async () => {
  const db = openDb();
  seed(db, [['2025-12-31', 5, 1], ['2026-01-01', 7]]);
  const v = await view(db, 'year');
  assert.deepEqual(v.buckets.map((b) => [b.key, b.counted_days]), [['2025', 1], ['2026', 347]]);
  assert.deepEqual([v.buckets[0].avg_members, v.buckets[0].avg_trials], [5, 1]);
  assert.equal(v.buckets[1].avg_members, 0.02);
  assert.equal(v.summary.max.key, '2025');
  const empty = await view(openDb(), 'year');
  assert.deepEqual([empty.buckets[0].counted_days, empty.buckets[0].avg_members, empty.buckets[0].avg_trials], [0, null, null]);
  assert.equal(empty.summary.max, null);
});

test('year view runs from the tracking year to this year', async () => {
  const db = openDb();
  seed(db, [['2024-05-01', 2], ['2026-12-01', 3]]);
  const v = await view(db, 'year', 'ignored');
  assert.deepEqual(v.buckets.map((b) => b.key), ['2024', '2025', '2026']);
  assert.deepEqual([v.prev_at, v.next_at, v.up, v.summary.previous], [null, null, null, null]);
  assert.equal(v.buckets[1].members, 0);
  const empty = await view(openDb(), 'year');
  assert.deepEqual(empty.buckets.map((b) => b.key), ['2026']);
  assert.equal(empty.summary.max, null);
  assert.equal(empty.summary.avg_per_day, null);
  assert.equal(empty.summary.counted_days, 0);
  assert.ok(empty.buckets[0].before_tracking);
});

test('window edges: January goes back to December, leap February', async () => {
  const db = openDb();
  seed(db, [['2025-12-31', 1], ['2028-02-29', 1]]);
  assert.equal((await visitsView(db, { unit: 'day', at: '2026-01', now: NOW })).prev_at, '2025-12');
  const noPrev = openDb();
  seed(noPrev, [['2026-01-01', 1]]);
  assert.equal((await visitsView(noPrev, { unit: 'day', at: '2026-01', now: NOW })).prev_at, null);
  const later = Date.parse('2028-03-05T00:00:00Z');
  assert.equal((await visitsView(db, { unit: 'day', at: '2028-02', now: later })).buckets.length, 29);
  assert.equal((await visitsView(db, { unit: 'day', at: '2026-02', now: NOW })).buckets.length, 28);
  assert.equal((await visitsView(db, { unit: 'day', at: '2026-04', now: NOW })).buckets.length, 30);
  assert.equal((await visitsView(db, { unit: 'day', at: '2025-12', now: NOW })).next_at, '2026-01');
});

test('Thai midnight (17:00Z) changes the current day', async () => {
  const db = openDb();
  const before = await visitsView(db, { unit: 'day', now: Date.parse('2026-12-12T16:59:59.999Z') });
  const after = await visitsView(db, { unit: 'day', now: Date.parse('2026-12-12T17:00:00.000Z') });
  assert.equal(before.buckets.filter((b) => !b.future).length, 12);
  assert.equal(after.buckets.filter((b) => !b.future).length, 13);
  const year = await visitsView(db, { unit: 'month', now: Date.parse('2026-12-31T17:00:00.000Z') });
  assert.equal(year.at, '2027');
});

test('max keeps the first bucket on a tie and is null at zero', async () => {
  const db = openDb();
  seed(db, [['2026-12-02', 5], ['2026-12-03', 3, 2]]);
  assert.equal((await view(db, 'day', '2026-12')).summary.max.key, '2026-12-02');
});

test('parseVisitsQuery validates', () => {
  const bad = (q) => assert.throws(() => parseVisitsQuery(q, NOW), (e) => e.status === 400 && e.message === 'ช่วงเวลาไม่ถูกต้อง', JSON.stringify(q));
  bad({ unit: 'week' });
  bad({ unit: 'day', at: '2026' });
  bad({ unit: 'month', at: '2026-12' });
  bad({ unit: 'day', at: '2019-05' });
  bad({ unit: 'month', at: '2019' });
  bad({ unit: 'day', at: '2027-01' });
  bad({ unit: 'month', at: '2027' });
  bad({ unit: 'day', at: '2026-13' });
  bad({ unit: ['day', 'month'] });
  bad({ unit: 'day', at: ['2026-12'] });
  assert.deepEqual(parseVisitsQuery({}, NOW), { unit: 'day', at: '2026-12' });
  assert.deepEqual(parseVisitsQuery({ unit: 'month' }, NOW), { unit: 'month', at: '2026' });
  assert.deepEqual(parseVisitsQuery({ unit: 'year', at: 'whatever' }, NOW), { unit: 'year', at: null });
});

test('visits CSV layout', async () => {
  const db = openDb();
  seed(db, [['2026-12-05', 10, 2], ['2026-12-06', 14, 3]]);
  const day = await visitsCsv(db, { unit: 'day', at: '2026-12', now: NOW });
  assert.equal(day.filename, 'visits-day-2026-12.csv');
  const lines = day.body.split('\r\n');
  assert.equal(lines.at(-1), '');
  assert.equal(lines[0], 'มุมมอง,รายวันของเดือน 2026-12');
  assert.equal(lines[1], '');
  assert.equal(lines[2], 'ช่วง,สมาชิก,guest,รวม');
  assert.equal(lines[3], '2026-12-01,,,');
  assert.equal(lines[7], '2026-12-05,10,2,12');
  assert.equal(lines.length, 3 + 13 + 1); // 3 header lines + 13 non-future days + trailing empty
  assert.ok(!day.body.includes('\n') || !/(?<!\r)\n/.test(day.body));
  const month = await visitsCsv(db, { unit: 'month', at: '2026', now: NOW });
  assert.equal(month.filename, 'visits-month-2026.csv');
  const m = month.body.split('\r\n');
  assert.equal(m[0], 'มุมมอง,รายเดือนของปี 2026');
  assert.equal(m[1], 'หมายเหตุ,รายเดือนและรายปีแสดงค่าเฉลี่ยต่อวัน');
  assert.equal(m[2], '');
  assert.equal(m[3], 'ช่วง,สมาชิกเฉลี่ยต่อวัน,guest เฉลี่ยต่อวัน,รวมเฉลี่ยต่อวัน,จำนวนวันที่นับ');
  assert.equal(m[4], '2026-01,,,,');
  assert.equal(m[15], '2026-12,2.67,0.56,3.22,9'); // 24 members, 5 guests over 9 counted days (since 12-05)
  const year = await visitsCsv(db, { unit: 'year', now: NOW });
  assert.equal(year.filename, 'visits-year-all.csv');
  assert.equal(year.body.split('\r\n')[0], 'มุมมอง,รายปี');
});

test('HTTP: permissions, shape, bad query, CSV bytes', async () => {
  const t = await startTestApp();
  try {
    const admin = await makeUser(t.db, 'admin', { role: 'admin' });
    const member = await makeUser(t.db, 'member');
    const url = '/api/v1/admin/dashboard/visits';
    assert.equal((await client(t.base).get(url)).status, 401);
    assert.equal((await (await loggedIn(t.base, member)).get(url)).status, 403);
    assert.equal((await (await loggedIn(t.base, member)).get(`${url}/export.csv`)).status, 403);
    const { token } = t.app.trials.create();
    const guest = await fetch(t.base + url, { headers: { Origin: ORIGIN, Cookie: `trial=${token}` } });
    assert.equal(guest.status, 403);
    assert.equal((await guest.json()).error.code, 'TRIAL_NOT_ALLOWED');
    const a = await loggedIn(t.base, admin);
    const ok = await a.get(url);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.at, thaiDay().slice(0, 7));
    assert.equal(ok.body.summary.counted_days, 1); // the admin's own request is the first visit
    const bad = await a.get(`${url}?unit=week`);
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'VALIDATION');
    assert.equal((await a.get(`${url}/export.csv?at=2019-01`)).status, 400);
    const csv = await fetch(`${t.base}${url}/export.csv?unit=year`, { headers: { Cookie: a.cookie() } });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type'), /text\/csv; charset=utf-8/);
    assert.equal(csv.headers.get('content-disposition'), 'attachment; filename="visits-year-all.csv"');
    const bytes = Buffer.from(await csv.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal((await t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE '%visit%'").get()).n, 0);
  } finally { await t.close(); }
});
