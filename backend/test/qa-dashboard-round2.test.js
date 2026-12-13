// QA (dashboard round 2, 2026-12-13): privacy of mistyped logins, IP, and per-person data behind data.view.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { maskAccount } from '../src/admin/actions.js';
import { visitsView } from '../src/admin/visits.js';
import { bumpDailyVisit } from '../src/db/visits.js';
import { openDb } from '../src/db/index.js';
import { ORIGIN, PASSWORD, loggedIn, makeUser, startTestApp } from './helpers.js';

let t;
let owner;
before(async () => {
  t = await startTestApp();
  owner = await makeUser(t.db, 'owner', { role: 'admin', isOwner: true });
});
after(() => t.close());

async function failLogin(email) {
  await fetch(`${t.base}/api/v1/auth/login`, {
    method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'wrong-pass-1' }),
  });
}

test('maskAccount hides a password typed into the email box even when it contains @', () => {
  // Someone types the password "Tiger@2024secret" in the email field: the dashboard must not show the part after @.
  const shown = maskAccount('Tiger@2024secret');
  assert.ok(!shown.includes('2024secret'), `shown: ${shown}`);
  assert.equal(maskAccount('somchai@gmail.com'), 'so•••@gmail.com');
});

test('dashboard JSON never carries a mistyped password or the request IP', async () => {
  await failLogin('Tiger@2024secret');
  const a = await loggedIn(t.base, owner);
  const body = JSON.stringify((await a.get('/api/v1/admin/dashboard?range=7d')).body);
  assert.ok(!body.includes('2024secret'), 'password tail leaked into activity');
  assert.ok(!body.includes('127.0.0.1') && !body.includes('::1'), 'IP leaked');
  for (const path of ['/api/v1/admin/dashboard/visits', '/api/v1/admin/dashboard/export.csv', '/api/v1/admin/dashboard/visits/export.csv']) {
    const res = await a.get(path);
    const text = typeof res.body === 'string' ? res.body : JSON.stringify(res.body);
    assert.ok(!text.includes('127.0.0.1') && !text.includes('::1') && !text.includes('2024secret'), path);
  }
});

test('per-person sim usage needs data.view; dash.view alone is not enough at the server', async () => {
  const m = await makeUser(t.db, 'plainmember');
  const c = await loggedIn(t.base, m);
  assert.equal((await c.get('/api/v1/admin/sim-usage')).status, 403);
  const res = await fetch(`${t.base}/api/v1/admin/sim-usage`);
  assert.equal(res.status, 401);
});

test('visits: month and year edges in Thai time', async () => {
  const db = openDb();
  await bumpDailyVisit(db, 'members', '2026-12-31');
  await bumpDailyVisit(db, 'members', '2027-01-01');
  await bumpDailyVisit(db, 'trials', '2027-01-01');
  // 2027-01-01 00:30 in Thailand = 2026-12-31T17:30Z
  const now = Date.parse('2026-12-31T17:30:00.000Z');
  const day = await visitsView(db, { unit: 'day', at: '2027-01', now });
  assert.equal(day.buckets.length, 31);
  assert.deepEqual(day.buckets[0], { key: '2027-01-01', members: 1, trials: 1, counted_days: 1, avg_members: 1, avg_trials: 1, weekend: false, before_tracking: false, future: false });
  assert.equal(day.buckets[1].future, true);
  assert.equal(day.prev_at, '2026-12');
  assert.equal(day.next_at, null);
  assert.equal(day.summary.previous.total, 1);
  const feb = await visitsView(db, { unit: 'day', at: '2028-02', now: Date.parse('2028-03-01T00:00:00Z') });
  assert.equal(feb.buckets.length, 29); // leap year
  const year = await visitsView(db, { unit: 'year', now });
  assert.deepEqual(year.buckets.map((b) => [b.key, b.members + b.trials]), [['2026', 1], ['2027', 2]]);
  const months = await visitsView(db, { unit: 'month', at: '2026', now });
  assert.equal(months.buckets[11].members, 1);
  assert.equal(months.next_at, '2027');
});

test('audit CSV with group keeps BOM and CRLF and neutralises formula summaries', async () => {
  await failLogin('=HYPERLINK("http://x")');
  const a = await loggedIn(t.base, owner);
  const res = await fetch(`${t.base}/api/v1/admin/audit/export.csv?group=security`, { headers: { Cookie: a.cookie() } });
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const text = bytes.toString('utf8').slice(1);
  assert.ok(!/[^\r]\n/.test(text));
  assert.ok(text.startsWith('id,at,actor,action,label,target_type,target_id,summary,ip\r\n'));
  assert.ok(!text.includes(',=HYPERLINK') && !text.includes(',"=HYPERLINK'));
  void PASSWORD;
});
