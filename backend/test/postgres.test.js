import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { assertSchemaCurrent, openPostgres, postgresSql } from '../src/db/postgres.js';
import { createApp } from '../src/app.js';
import { createUser } from '../src/auth/users.js';
import { writeAudit } from '../src/db/audit.js';
import { bumpDailyVisit } from '../src/db/visits.js';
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
    const migrations = readdirSync(migrationDir).filter(name => name.endsWith('.sql')).sort();
    assert.equal(migrations.at(-1), '007_tour_done.sql');
    for (const name of migrations.slice(0, -3)) {
      const migration = readFileSync(new URL(name, migrationDir), 'utf8');
      await admin.exec(migration.replace(/\bmbot2\b/g, schema));
    }
    db = await openPostgres(process.env.MBOT2_TEST_DATABASE_URL, { schema });
    // Before 005: the backend must refuse to start, and existing users must survive 005.
    await assert.rejects(assertSchemaCurrent(db), /migration 005/);
    await db.prepare('INSERT INTO users (id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('00000000-0000-4000-8000-000000000005', 'before005@test.local', 'Before', 'hash', '2026-01-01T00:00:00.000Z');
    const migration005 = readFileSync(new URL('005_email_signup.sql', migrationDir), 'utf8').replace(/\bmbot2\b/g, schema);
    await admin.exec(migration005);
    await admin.exec(migration005);
    // Before 006: the backend must refuse to start until daily_visits exists.
    await assert.rejects(assertSchemaCurrent(db), /migration 006/);
    const migration006 = readFileSync(new URL('006_daily_visits.sql', migrationDir), 'utf8').replace(/\bmbot2\b/g, schema);
    await admin.exec(migration006);
    await admin.exec(migration006);
    // Before 007: the backend must refuse to start until users.tour_done_at exists; old users get null.
    await assert.rejects(assertSchemaCurrent(db), /migration 007/);
    const migration007 = readFileSync(new URL('007_tour_done.sql', migrationDir), 'utf8').replace(/\bmbot2\b/g, schema);
    await admin.exec(migration007);
    await admin.exec(migration007);
    assert.equal((await db.prepare('SELECT tour_done_at FROM users WHERE email = ?').get('before005@test.local')).tour_done_at, null);
    await assertSchemaCurrent(db);
    await bumpDailyVisit(db, 'members', '2026-12-13');
    await bumpDailyVisit(db, 'members', '2026-12-13');
    assert.equal((await db.prepare('SELECT members FROM daily_visits WHERE day = ?').get('2026-12-13')).members, 2);
    await db.prepare('DELETE FROM daily_visits').run();
    const before005 = await db.prepare('SELECT needs_display_name, email_verified_at FROM users WHERE email = ?').get('before005@test.local');
    assert.equal(before005.needs_display_name, 0);
    assert.equal(before005.email_verified_at, null);
    await assert.rejects(db.prepare('UPDATE users SET needs_display_name = 2').run(), (error) => error.code === '23514');
    await db.prepare('INSERT INTO email_signups (email, code_hash, sent_at, expires_at) VALUES (?, ?, ?, ?)')
      .run('pg@test.local', 'scrypt$x$y', '2026-01-01T00:00:00.000Z', '2026-01-01T00:10:00.000Z');
    await assert.rejects(db.prepare('UPDATE email_signups SET attempts = 6').run(), (error) => error.code === '23514');
    await db.prepare('DELETE FROM email_signups').run();
    await db.prepare('DELETE FROM users WHERE email = ?').run('before005@test.local');
    const owner = await createUser(db, { email: 'owner@test.local', displayName: 'Owner',
      password: 'correct-horse-9', role: 'admin', isOwner: true });
    assert.equal(owner.needs_display_name, 0);
    const emailUser = await createUser(db, { email: 'mail@test.local', displayName: 'mail', password: 'correct-horse-9',
      emailVerifiedAt: new Date().toISOString(), needsDisplayName: true });
    assert.equal(emailUser.needs_display_name, 1);
    assert.ok(emailUser.email_verified_at);
    assert.equal(await seedLessons(db), 13);

    // Migration 004: password-less Google accounts, unique subjects, invite → open, safe to re-run.
    await assertSchemaCurrent(db);
    const googleUser = await createUser(db, { email: 'google@test.local', displayName: 'Google', password: null, googleSub: 'pg-sub-1' });
    assert.equal(googleUser.password_hash, null);
    assert.equal(googleUser.google_sub, 'pg-sub-1');
    await assert.rejects(createUser(db, { email: 'google2@test.local', displayName: 'Google 2', password: null, googleSub: 'pg-sub-1' }),
      (error) => error.code === '23505');
    await db.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value')
      .run('registration', JSON.stringify('invite'));
    const migration004 = readFileSync(new URL('004_google_login.sql', migrationDir), 'utf8');
    await admin.exec(migration004.replace(/\bmbot2\b/g, schema));
    assert.equal((await db.prepare("SELECT value FROM site_settings WHERE key = 'registration'").get()).value, '"open"');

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
    for (const path of ['/api/v1/site', '/api/v1/admin/dashboard', '/api/v1/admin/dashboard?range=all', '/api/v1/admin/users',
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
