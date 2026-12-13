// QA (owner dashboard, 2026-12-13): checks that guard the visit counter and the CSV bytes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, userForToken } from '../src/auth/sessions.js';
import { openDb } from '../src/db/index.js';
import { writeAudit } from '../src/db/audit.js';
import { loggedIn, makeUser, startTestApp } from './helpers.js';

test('a failed daily_visits write does not break authentication', async () => {
  const db = openDb();
  const user = await makeUser(db, 'a');
  const token = await createSession(db, user.id);
  db.prepare('DROP TABLE daily_visits').run(); // any write failure of the counter (lock, missing table, constraint)
  const seen = await userForToken(db, token).catch((error) => error);
  assert.ok(!(seen instanceof Error), `userForToken threw: ${seen?.message}`);
  assert.equal(seen?.id, user.id);
});

test('dashboard and audit CSV bytes: BOM, CRLF, ASCII filename, formula cells neutralised', async () => {
  const t = await startTestApp();
  try {
    const owner = await makeUser(t.db, 'owner', { role: 'admin', isOwner: true });
    const evil = await makeUser(t.db, '=cmd|"/c calc"!A1');
    await writeAudit(t.db, { actorId: evil.id, action: 'user.profile', summary: '@SUM(1+1)\tx', ip: '+1' });
    const a = await loggedIn(t.base, owner);
    for (const range of ['7d', '30d', 'all']) {
      const res = await fetch(`${t.base}/api/v1/admin/dashboard/export.csv?range=${range}`, { headers: { cookie: a.cookie() } });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-disposition'), new RegExp(`^attachment; filename="dashboard-${range}-\\d{4}-\\d{2}-\\d{2}\\.csv"$`));
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
      const text = bytes.toString('utf8').slice(1);
      assert.ok(!/[^\r]\n/.test(text), 'every line ends with CRLF');
    }
    const audit = await a.get('/api/v1/admin/audit/export.csv');
    const raw = audit.body;
    assert.ok(raw.includes(`"'=cmd|""/c calc""!A1"`), 'actor name starting with = is prefixed with a quote');
    assert.ok(raw.includes("'@SUM(1+1)\tx"), 'summary starting with @ is prefixed');
    assert.ok(raw.includes(",'+1"), 'ip starting with + is prefixed');
  } finally {
    await t.close();
  }
});
