import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { openPostgres, postgresSql } from '../src/db/postgres.js';
import { createApp } from '../src/app.js';
import { createUser } from '../src/auth/users.js';
import { writeAudit } from '../src/db/audit.js';
import { seedLessons } from '../src/content/seed.js';
import { MissionRecorder } from '../src/missions/recorder.js';
import { saveMission, getMission } from '../src/missions/repo.js';
import { createBackup, testRestore, restoreBackup } from '../src/system/backups.js';
import { client } from './helpers.js';

test('PostgreSQL placeholders preserve quoted text and comments', () => {
  assert.equal(postgresSql("SELECT '?' AS text, ? AS value -- ?\n"),
    "SELECT '?' AS text, $1 AS value -- ?\n");
});

test('Supabase integration uses a disposable schema', {
  skip: !process.env.MBOT2_TEST_DATABASE_URL,
  timeout: 180000,
}, async () => {
  const admin = await openPostgres(process.env.MBOT2_TEST_DATABASE_URL);
  const schema = 'mbot2_test_' + randomBytes(6).toString('hex');
  let db;
  let app;
  const dir = mkdtempSync(join(tmpdir(), 'mbot2-pg-test-'));
  try {
    const migrationDir = new URL('../migrations/postgres/', import.meta.url);
    for (const name of readdirSync(migrationDir).filter(name => name.endsWith('.sql')).sort()) {
      const migration = readFileSync(new URL(name, migrationDir), 'utf8');
      await admin.exec(migration.replace(/\bmbot2\b/g, schema));
    }
    db = await openPostgres(process.env.MBOT2_TEST_DATABASE_URL, { schema });
    const owner = await createUser(db, { email: 'owner@test.local', displayName: 'Owner',
      password: 'correct-horse-9', role: 'admin', isOwner: true });
    assert.equal(await seedLessons(db), 13);

    // A rollback must also undo writes after an await and release its pinned connection.
    await assert.rejects(db.transaction(async () => {
      await db.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?)').run('rollback_probe', 'true');
      await Promise.resolve();
      throw new Error('rollback test');
    }), /rollback test/);
    assert.equal(await db.prepare('SELECT * FROM site_settings WHERE key = ?').get('rollback_probe'), undefined);

    app = createApp({ db, backupDir: dir });
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
    const c = client('http://127.0.0.1:' + app.server.address().port);
    assert.equal((await c.post('/api/v1/auth/login', { email: 'OWNER@test.local', password: 'correct-horse-9' })).status, 200);
    assert.equal((await c.get('/api/v1/me')).body.user.id, owner.id);
    for (const path of ['/api/v1/site', '/api/v1/admin/dashboard', '/api/v1/admin/users',
      '/api/v1/admin/activity', '/api/v1/lessons', '/api/v1/missions', '/api/v1/admin/system']) {
      const response = await c.get(path);
      assert.equal(response.status, 200, path + ' failed');
    }

    const id = await saveMission(db, owner.id, {
      source: 'sim', world: 'Map1', robot_count: 1, result: 'ok', started_at: new Date().toISOString(),
      ended_at: new Date().toISOString(), duration_s: 1, junction_count: 1, dead_end_count: 0,
      env: {}, map: { paths: {} }, log: [], robots: [
        { robot_ns: 'mbot1', reached_goal_at: null, distance_m: 1 },
      ],
    });
    assert.equal((await getMission(db, id)).world, 'Map1');
    let observedTime = Date.now();
    const recorder = new MissionRecorder({ now: () => observedTime });
    recorder.begin({ world: 'MapSwarm1', robotCount: 1, startedBy: owner.id });
    const observation = (x, state) => ({
      goal_count: 2, goal: null,
      goals: [{ x: 1, y: 0, robot: 'mbot1' }, { x: 2, y: 2, robot: 'mbot2' }],
      routing_revision: 2,
      junctions: [
        { id: 1, kind: 'JUNCTION', x: 0, y: 0, branches: { 0: { leads_to: { node: 2 } } } },
        { id: 2, kind: 'GOAL', x: 1, y: 0, branches: {} },
        { id: 3, kind: 'GOAL', x: 2, y: 2, branches: {} },
      ],
      robots: { mbot1: { x, y: 0, heading: 0, state } },
      goal_plans: { mbot1: { phase: 'ROUTE', plan_id: 1, distance: 1,
        route: [{ node: 1, x: 0, y: 0, exit_dir: 0, heading: 0 }] } },
    });
    recorder.observe(observation(0, 'FOLLOW'));
    for (const x of [0.25, 0.5, 0.75, 1]) {
      observedTime += 1000;
      recorder.observe(observation(x, x === 1 ? 'GOAL_REACHED' : 'FOLLOW'));
    }
    recorder.end();
    const recordedId = await saveMission(db, owner.id, recorder.summary());
    const recorded = await getMission(db, recordedId);
    assert.equal(recorded.analysis.goals.length, 2);
    assert.equal(recorded.analysis.runs[0].elapsed_s, 4);
    assert.equal(recorded.analysis.runs[0].actual_distance_m, 1);
    assert.equal(recorded.analysis.runs[0].result, 'reached');
    assert.equal(recorded.analysis.routes[0].start_x, 0);
    const compared = await c.get('/api/v1/missions/' + recordedId + '/route-comparison');
    assert.equal(compared.status, 200);
    assert.equal(compared.body.groups.length, 1);
    assert.equal(compared.body.groups[0].avg_elapsed_speed_mps, 0.25);
    assert.equal((await c.get('/api/v1/missions/' + recordedId + '/goals')).body.items.length, 2);
    await assert.rejects(db.prepare('UPDATE mission_robots SET assigned_goal_id = ? WHERE mission_id = ?')
      .run(recorded.analysis.goals[0].id, id), (error) => error.code === '23503');

    const backup = await createBackup(db, dir, 'manual');
    assert.equal(backup.ok, true, backup.error);
    await db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run('Changed', owner.id);
    const result = await testRestore(db, dir, backup.id);
    assert.equal(result.ok, true);
    assert.equal((await db.prepare('SELECT display_name FROM users WHERE id = ?').get(owner.id)).display_name, 'Changed');
    await restoreBackup(db, dir, backup.id);
    assert.equal((await db.prepare('SELECT display_name FROM users WHERE id = ?').get(owner.id)).display_name, 'Owner');
    assert.equal((await c.get('/api/v1/me')).body.user.id, owner.id);

    // RLS stays enabled and history remains append-only.
    await writeAudit(db, { action: 'test', summary: 'PostgreSQL append-only check' });
    await assert.rejects(db.prepare('DELETE FROM audit_log').run(), /append-only/);
    assert.equal((await db.query("SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relkind='r' AND NOT c.relrowsecurity", [schema])).rows[0].n, 0);
  } finally {
    if (app) await app.close();
    if (db) await db.close();
    await admin.exec('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
