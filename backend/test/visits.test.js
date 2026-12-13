import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, userForToken } from '../src/auth/sessions.js';
import { openDb } from '../src/db/index.js';
import { addDays, bumpDailyVisit, dailyVisitsSince, thaiDay, thaiDayStartIso, trackingSince } from '../src/db/visits.js';
import { makeUser } from './helpers.js';

const rowFor = (db, day) => db.prepare('SELECT members, trials, trial_signups FROM daily_visits WHERE day = ?').get(day);

test('thaiDay switches at 17:00Z', () => {
  assert.equal(thaiDay('2026-12-12T16:59:59.999Z'), '2026-12-12');
  assert.equal(thaiDay('2026-12-12T17:00:00.000Z'), '2026-12-13');
  assert.equal(thaiDay(Date.parse('2026-12-12T17:00:00.000Z')), '2026-12-13');
  assert.equal(thaiDay(new Date('2026-12-12T17:00:00.000Z')), '2026-12-13');
  assert.equal(thaiDayStartIso('2026-12-13'), '2026-12-12T17:00:00.000Z');
  assert.equal(addDays('2026-12-01', -1), '2026-11-30');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('bumpDailyVisit upserts one row per day', async () => {
  const db = openDb();
  await bumpDailyVisit(db, 'members', '2026-12-13');
  await bumpDailyVisit(db, 'members', '2026-12-13');
  await bumpDailyVisit(db, 'trials', '2026-12-13');
  assert.deepEqual({ ...await rowFor(db, '2026-12-13') }, { members: 2, trials: 1, trial_signups: 0 });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM daily_visits').get()).n, 1);
});

test('bumpDailyVisit rejects unknown field', async () => {
  const db = openDb();
  await assert.rejects(bumpDailyVisit(db, 'members; DROP TABLE users', '2026-12-13'), /Unknown visit field/);
  await assert.rejects(bumpDailyVisit(db, 'day', '2026-12-13'), /Unknown visit field/);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM users').get()).n, 0);
});

async function signedIn(db, name) {
  const user = await makeUser(db, name);
  return { user, token: await createSession(db, user.id) };
}

test('a member is counted once per Thai day', async () => {
  const db = openDb();
  const { token } = await signedIn(db, 'a');
  assert.ok(await userForToken(db, token));
  assert.ok(await userForToken(db, token));
  assert.equal((await rowFor(db, thaiDay())).members, 1);
});

test('concurrent first requests count once', async () => {
  const db = openDb();
  const { token } = await signedIn(db, 'a');
  await Promise.all([userForToken(db, token), userForToken(db, token)]);
  assert.equal((await rowFor(db, thaiDay())).members, 1);
});

test('a member seen yesterday counts again today', async () => {
  const db = openDb();
  const { user, token } = await signedIn(db, 'a');
  await userForToken(db, token);
  const lastNight = new Date(Date.parse(thaiDayStartIso(thaiDay())) - 1).toISOString();
  await db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(lastNight, user.id);
  await userForToken(db, token);
  assert.equal((await rowFor(db, thaiDay())).members, 2);
  const seen = (await db.prepare('SELECT last_seen_at FROM users WHERE id = ?').get(user.id)).last_seen_at;
  assert.ok(seen > lastNight);
});

test('two members count separately', async () => {
  const db = openDb();
  const a = await signedIn(db, 'a');
  const b = await signedIn(db, 'b');
  await userForToken(db, a.token);
  await userForToken(db, b.token);
  assert.equal((await rowFor(db, thaiDay())).members, 2);
});

test('dailyVisitsSince lists days in order and trackingSince is the first day', async () => {
  const db = openDb();
  assert.equal(await trackingSince(db), null);
  assert.deepEqual(await dailyVisitsSince(db, '2026-12-01'), []);
  await bumpDailyVisit(db, 'trials', '2026-12-10');
  await bumpDailyVisit(db, 'members', '2026-12-05');
  await bumpDailyVisit(db, 'members', '2026-11-01');
  assert.equal(await trackingSince(db), '2026-11-01');
  const rows = await dailyVisitsSince(db, '2026-12-01');
  assert.deepEqual(rows.map((r) => ({ ...r })), [
    { day: '2026-12-05', members: 1, trials: 0, trial_signups: 0 },
    { day: '2026-12-10', members: 0, trials: 1, trial_signups: 0 },
  ]);
});

test('last_seen_at never moves backwards and a stale request does not recount', async () => {
  const db = openDb();
  const { user, token } = await signedIn(db, 'a');
  await userForToken(db, token);
  const seen = (await db.prepare('SELECT last_seen_at FROM users WHERE id = ?').get(user.id)).last_seen_at;
  const future = new Date(Date.parse(seen) + 60000).toISOString();
  await db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(future, user.id);
  await userForToken(db, token);
  assert.equal((await db.prepare('SELECT last_seen_at FROM users WHERE id = ?').get(user.id)).last_seen_at, future);
  assert.equal((await rowFor(db, thaiDay())).members, 1);
});
