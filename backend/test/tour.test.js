import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ORIGIN, client, loggedIn, makeUser, startTestApp } from './helpers.js';

const DONE = '/api/v1/me/tour/done';

test('new users start with tour_done_at null', async () => {
  const t = await startTestApp();
  try {
    const c = await loggedIn(t.base, await makeUser(t.db, 'm'));
    const me = (await c.get('/api/v1/me')).body;
    assert.equal(me.user.tour_done_at, null);
    assert.ok('tour_done_at' in me.user);
  } finally { await t.close(); }
});

test('POST /me/tour/done sets the time once', async () => {
  const t = await startTestApp();
  try {
    const user = await makeUser(t.db, 'm');
    const c = await loggedIn(t.base, user);
    const first = await c.post(DONE, {});
    assert.equal(first.status, 200);
    assert.ok(Math.abs(Date.parse(first.body.user.tour_done_at) - Date.now()) < 5000);
    assert.deepEqual(first.body.permissions, ['console.view', 'console.stop', 'console.use', 'history.own']);
    assert.ok(!('trial' in first.body));
    await new Promise((r) => setTimeout(r, 15));
    const second = await c.post(DONE, {});
    assert.equal(second.body.user.tour_done_at, first.body.user.tour_done_at);
    assert.equal((await c.get('/api/v1/me')).body.user.tour_done_at, first.body.user.tour_done_at);
    // only the caller's own row changes
    const other = await makeUser(t.db, 'o');
    assert.equal((await t.db.prepare('SELECT tour_done_at FROM users WHERE id = ?').get(other.id)).tour_done_at, null);
    assert.equal((await t.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE '%tour%'").get()).n, 0);
  } finally { await t.close(); }
});

test('tour needs login; guests get TRIAL_NOT_ALLOWED', async () => {
  const t = await startTestApp();
  try {
    assert.equal((await client(t.base).post(DONE, {})).status, 401);
    const { token } = t.app.trials.create();
    const res = await fetch(t.base + DONE, { method: 'POST', headers: { Origin: ORIGIN, Cookie: `trial=${token}`, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, 'TRIAL_NOT_ALLOWED');
  } finally { await t.close(); }
});

test('tour is rate limited', async () => {
  const t = await startTestApp();
  try {
    const c = await loggedIn(t.base, await makeUser(t.db, 'm'));
    for (let i = 0; i < 20; i += 1) assert.equal((await c.post(DONE, {})).status, 200);
    const limited = await c.post(DONE, {});
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.code, 'RATE_LIMITED');
  } finally { await t.close(); }
});
