import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openDb } from '../src/db/index.js';
import { createBackup, restoreBackup, RESTORE_TABLES, testRestore } from '../src/system/backups.js';

const NEW_TABLES = new Set(['mission_goals', 'mission_routes', 'route_runs', 'mission_phase_events']);
const NEW_COLUMNS = {
  missions: new Set(['expected_goal_count', 'current_phase', 'exploration_completed_at', 'all_goals_found_at']),
  mission_robots: new Set(['assigned_goal_id', 'reached_goal_id']),
  // Added by migrations 004, 005 and 007; pre-goal backups also predate them.
  users: new Set(['google_sub', 'email_verified_at', 'needs_display_name', 'tour_done_at']),
};
const quote = (name) => '"' + name.replaceAll('"', '""') + '"';

// This harness executes actual SQLite FK/check constraints and async transactions,
// while replacing PostgreSQL catalog/lock/sequence queries. Server SQL is tested separately.
function asyncLogicalDb(raw) {
  return {
    kind: 'postgres',
    prepare(sql) {
      const stmt = raw.prepare(sql);
      return { get: async (...p) => stmt.get(...p), all: async (...p) => stmt.all(...p), run: async (...p) => stmt.run(...p) };
    },
    async exec(sql) {
      if (!sql.startsWith('SET TRANSACTION') && !sql.startsWith('LOCK TABLE')) raw.exec(sql);
    },
    async query(sql, params) {
      if (sql.includes('information_schema.columns')) {
        return { rows: raw.prepare('PRAGMA table_info(' + quote(params[0]) + ')').all().map((c) => ({ column_name: c.name })) };
      }
      if (sql.includes('pg_get_serial_sequence')) return { rows: [{ seq: null }] };
      throw new Error('Unexpected catalog query: ' + sql);
    },
    async transaction(fn) {
      raw.exec('BEGIN');
      try { const out = await fn(); raw.exec('COMMIT'); return out; }
      catch (error) { raw.exec('ROLLBACK'); throw error; }
    },
  };
}

function fixture() {
  const raw = openDb();
  const dir = mkdtempSync(join(tmpdir(), 'mbot2-backup-migration-'));
  raw.prepare('INSERT INTO users (id,email,display_name,password_hash,created_at) VALUES (?,?,?,?,?)')
    .run('u', 'u@example.test', 'original', 'hash', '2026-01-01');
  raw.prepare('INSERT INTO missions (user_id,world,robot_count,result,started_at,ended_at,duration_s) VALUES (?,?,?,?,?,?,?)')
    .run('u', 'maze', 2, 'ok', '2026-01-01', '2026-01-01', 1);
  raw.prepare('INSERT INTO mission_robots (mission_id,robot_ns,display_name,color) VALUES (?,?,?,?)')
    .run(1, 'r1', 'Robot', '#ffffff');
  return { raw, dir, close() { raw.close(); rmSync(dir, { recursive: true, force: true }); } };
}

function previousTables(raw) {
  return Object.fromEntries(RESTORE_TABLES.filter((table) => !NEW_TABLES.has(table) && table !== 'daily_visits').map((table) => {
    const columns = raw.prepare('PRAGMA table_info(' + quote(table) + ')').all()
      .map((c) => c.name).filter((column) => !NEW_COLUMNS[table]?.has(column));
    const rows = raw.prepare('SELECT ' + columns.map(quote).join(',') + ' FROM ' + quote(table)).all();
    return [table, { columns, rows }];
  }));
}
function register(raw, file) {
  return Number(raw.prepare('INSERT INTO backups (at,kind,file,ok) VALUES (?,?,?,1)')
    .run('2026-01-01', 'manual', file).lastInsertRowid);
}
function legacyJson(raw, dir) {
  const payload = { format: 'mbot2-postgres-v1', at: '2026-01-01', tables: previousTables(raw) };
  const snapshot = { ...payload, sha256: createHash('sha256').update(JSON.stringify(payload)).digest('hex') };
  writeFileSync(join(dir, 'legacy.json'), JSON.stringify(snapshot));
  return register(raw, 'legacy.json');
}
function legacySqlite(raw, dir) {
  const copy = new DatabaseSync(join(dir, 'legacy.db'));
  try {
    for (const [table, { columns, rows }] of Object.entries(previousTables(raw))) {
      copy.exec('CREATE TABLE ' + quote(table) + ' (' + columns.map(quote).join(',') + ')');
      for (const row of rows) copy.prepare('INSERT INTO ' + quote(table) + ' VALUES (' + columns.map(() => '?').join(',') + ')')
        .run(...columns.map((c) => row[c]));
    }
  } finally { copy.close(); }
  return register(raw, 'legacy.db');
}
function assertLegacyDefaults(raw) {
  const mission = raw.prepare('SELECT * FROM missions').get();
  assert.equal(mission.expected_goal_count, 1);
  assert.equal(mission.current_phase, 'ENDED');
  assert.equal(mission.exploration_completed_at, null);
  assert.equal(mission.all_goals_found_at, null);
  const robot = raw.prepare('SELECT * FROM mission_robots').get();
  assert.equal(robot.assigned_goal_id, null);
  assert.equal(robot.reached_goal_id, null);
  for (const table of NEW_TABLES) assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM ' + quote(table)).get().n, 0);
}

for (const provider of ['sqlite', 'logical']) {
  for (const format of ['sqlite', 'json']) {
    test('restore pre-goal ' + format + ' backup into ' + provider + ' fills only new mission defaults', async () => {
      const f = fixture();
      try {
        const id = format === 'sqlite' ? legacySqlite(f.raw, f.dir) : legacyJson(f.raw, f.dir);
        const db = provider === 'logical' ? asyncLogicalDb(f.raw) : f.raw;
        f.raw.prepare("UPDATE missions SET expected_goal_count = 3, current_phase = 'EXPLORE', exploration_completed_at = 'changed', all_goals_found_at = 'changed'").run();
        await restoreBackup(db, f.dir, id);
        assertLegacyDefaults(f.raw);
      } finally { f.close(); }
    });
  }
}

for (const provider of ['sqlite', 'logical']) {
  for (const format of ['sqlite', 'json']) {
    test('backups made before migration 004 restore with google_sub null (' + format + ' into ' + provider + ')', async () => {
      const f = fixture();
      try {
        const id = format === 'sqlite' ? legacySqlite(f.raw, f.dir) : legacyJson(f.raw, f.dir);
        f.raw.prepare("UPDATE users SET google_sub = 'linked-after-backup'").run();
        const db = provider === 'logical' ? asyncLogicalDb(f.raw) : f.raw;
        await restoreBackup(db, f.dir, id);
        const users = f.raw.prepare('SELECT * FROM users').all();
        assert.equal(users.length, 1);
        for (const user of users) assert.equal(user.google_sub, null);
        assert.equal(users[0].password_hash, 'hash');
      } finally { f.close(); }
    });
  }
}

for (const provider of ['sqlite', 'logical']) {
  for (const format of ['sqlite', 'json']) {
    test('pre-005 backup restores with needs_display_name 0 (' + format + ' into ' + provider + ')', async () => {
      const f = fixture();
      try {
        const id = format === 'sqlite' ? legacySqlite(f.raw, f.dir) : legacyJson(f.raw, f.dir);
        f.raw.prepare("UPDATE users SET needs_display_name = 1, email_verified_at = '2026-12-12T00:00:00.000Z'").run();
        const db = provider === 'logical' ? asyncLogicalDb(f.raw) : f.raw;
        await restoreBackup(db, f.dir, id);
        const users = f.raw.prepare('SELECT * FROM users').all();
        assert.equal(users.length, 1);
        assert.equal(users[0].needs_display_name, 0);
        assert.equal(users[0].email_verified_at, null);
        assert.equal(users[0].display_name, 'original');
      } finally { f.close(); }
    });
  }
}

for (const provider of ['sqlite', 'logical']) {
  for (const format of ['sqlite', 'json']) {
    test('pre-006 backup restores with an empty daily_visits (' + format + ' into ' + provider + ')', async () => {
      const f = fixture();
      try {
        const id = format === 'sqlite' ? legacySqlite(f.raw, f.dir) : legacyJson(f.raw, f.dir);
        f.raw.prepare('INSERT INTO daily_visits (day, members) VALUES (?, ?)').run('2026-12-13', 5);
        const db = provider === 'logical' ? asyncLogicalDb(f.raw) : f.raw;
        await restoreBackup(db, f.dir, id);
        assert.equal(f.raw.prepare('SELECT COUNT(*) AS n FROM daily_visits').get().n, 0);
        assert.equal(f.raw.prepare('SELECT display_name FROM users').get().display_name, 'original');
      } finally { f.close(); }
    });
  }
}

for (const provider of ['sqlite', 'logical']) {
  for (const format of ['sqlite', 'json']) {
    test('pre-007 backup restores with tour_done_at null (' + format + ' into ' + provider + ')', async () => {
      const f = fixture();
      try {
        const id = format === 'sqlite' ? legacySqlite(f.raw, f.dir) : legacyJson(f.raw, f.dir);
        f.raw.prepare("UPDATE users SET tour_done_at = '2026-12-13T00:00:00.000Z'").run();
        const db = provider === 'logical' ? asyncLogicalDb(f.raw) : f.raw;
        await restoreBackup(db, f.dir, id);
        assert.equal(f.raw.prepare('SELECT tour_done_at FROM users').get().tour_done_at, null);
      } finally { f.close(); }
    });
  }
}

test('daily_visits is backed up and restored by current backups', async () => {
  const f = fixture();
  try {
    f.raw.prepare('INSERT INTO daily_visits (day, members, trials) VALUES (?, ?, ?)').run('2026-12-13', 5, 2);
    const backup = await createBackup(f.raw, f.dir);
    f.raw.prepare('UPDATE daily_visits SET members = 99').run();
    await restoreBackup(f.raw, f.dir, backup.id);
    assert.equal(f.raw.prepare('SELECT members FROM daily_visits').get().members, 5);
  } finally { f.close(); }
});

test('email_signups is never backed up or restored', () => {
  assert.equal(RESTORE_TABLES.includes('email_signups'), false);
});

test('legacy logical checksum is verified before normalization', async () => {
  const f = fixture();
  try {
    const id = legacyJson(f.raw, f.dir);
    const path = join(f.dir, 'legacy.json');
    const snapshot = JSON.parse(readFileSync(path, 'utf8'));
    snapshot.tables.missions.rows[0].world = 'tampered';
    writeFileSync(path, JSON.stringify(snapshot));
    await assert.rejects(() => restoreBackup(asyncLogicalDb(f.raw), f.dir, id), { code: 'INVALID_BACKUP' });
    assert.equal(f.raw.prepare('SELECT world FROM missions').get().world, 'maze');
  } finally { f.close(); }
});

test('legacy compatibility still rejects missing unrelated columns', async () => {
  const f = fixture();
  try {
    const id = legacyJson(f.raw, f.dir);
    const path = join(f.dir, 'legacy.json');
    const snapshot = JSON.parse(readFileSync(path, 'utf8'));
    snapshot.tables.users.columns = snapshot.tables.users.columns.filter((c) => c !== 'password_hash');
    for (const row of snapshot.tables.users.rows) delete row.password_hash;
    const { sha256: _old, ...payload } = snapshot;
    snapshot.sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    writeFileSync(path, JSON.stringify(snapshot));
    await assert.rejects(() => restoreBackup(asyncLogicalDb(f.raw), f.dir, id), { code: 'INVALID_BACKUP' });
  } finally { f.close(); }
});

for (const provider of ['sqlite', 'logical']) {
  test('current ' + provider + ' backup preserves goals, routes, runs, phases and robot goal links', async () => {
    const f = fixture();
    try {
      f.raw.prepare('INSERT INTO mission_goals (mission_id,goal_key,x,y,found_by,found_at) VALUES (?,?,?,?,?,?)')
        .run(1, 'goal-a', 1.5, 2.5, 'r1', '2026-01-01');
      f.raw.prepare('INSERT INTO mission_routes (mission_id,route_key,robot_ns,goal_id,nodes) VALUES (?,?,?,?,?)')
        .run(1, 'route-a', 'r1', 1, '[1,2]');
      f.raw.prepare('INSERT INTO route_runs (mission_id,route_id,robot_ns,goal_id,started_at,result) VALUES (?,?,?,?,?,?)')
        .run(1, 1, 'r1', 1, '2026-01-01', 'reached');
      f.raw.prepare('INSERT INTO mission_phase_events (mission_id,robot_ns,phase,at,reason) VALUES (?,?,?,?,?)')
        .run(1, 'r1', 'ENDED', '2026-01-01', 'all goals reached');
      f.raw.prepare('UPDATE mission_robots SET assigned_goal_id = 1, reached_goal_id = 1').run();
      f.raw.prepare("UPDATE missions SET expected_goal_count = 2, current_phase = 'ENDED', exploration_completed_at = '2026-01-01', all_goals_found_at = '2026-01-01'").run();
      const tables = ['missions', ...NEW_TABLES, 'mission_robots'];
      const before = Object.fromEntries(tables.map((t) => [t, f.raw.prepare('SELECT * FROM ' + quote(t)).all()]));
      const db = provider === 'logical' ? asyncLogicalDb(f.raw) : f.raw;
      const backup = await createBackup(db, f.dir);
      assert.equal(backup.ok, true);
      if (provider === 'logical') {
        const snapshot = JSON.parse(readFileSync(join(f.dir, backup.file), 'utf8'));
        for (const table of NEW_TABLES) assert.equal(snapshot.tables[table].rows.length, 1);
      }
      f.raw.prepare('UPDATE mission_goals SET x = 99').run();
      assert.equal((await testRestore(db, f.dir, backup.id)).ok, true);
      assert.equal(f.raw.prepare('SELECT x FROM mission_goals').get().x, 99);
      await restoreBackup(db, f.dir, backup.id);
      for (const table of tables) assert.deepEqual(f.raw.prepare('SELECT * FROM ' + quote(table)).all(), before[table]);
    } finally { f.close(); }
  });
}

test('route snapshots predating origin coordinates restore unknown origins as null', async () => {
  const f = fixture();
  try {
    const db = asyncLogicalDb(f.raw);
    f.raw.prepare('INSERT INTO mission_routes (mission_id,route_key,robot_ns,start_node) VALUES (?,?,?,?)')
      .run(1, 'old-route', 'r1', 1);
    const backup = await createBackup(db, f.dir);
    const path = join(f.dir, backup.file);
    const snapshot = JSON.parse(readFileSync(path, 'utf8'));
    snapshot.tables.mission_routes.columns = snapshot.tables.mission_routes.columns.filter((c) => !['start_x', 'start_y'].includes(c));
    for (const row of snapshot.tables.mission_routes.rows) {
      delete row.start_x;
      delete row.start_y;
    }
    const { sha256: _old, ...payload } = snapshot;
    snapshot.sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    writeFileSync(path, JSON.stringify(snapshot));
    await restoreBackup(db, f.dir, backup.id);
    const route = f.raw.prepare('SELECT * FROM mission_routes').get();
    assert.equal(route.start_x, null);
    assert.equal(route.start_y, null);
    assert.equal(route.start_node, 1);
  } finally { f.close(); }
});

test('SQLite restore rolls back incompatible preserved sessions and retains FK enforcement', async () => {
  const f = fixture();
  try {
    const backup = await createBackup(f.raw, f.dir);
    f.raw.prepare('INSERT INTO users (id,email,display_name,password_hash,created_at) VALUES (?,?,?,?,?)')
      .run('new', 'new@example.test', 'post-backup user', 'hash', '2026-01-01');
    f.raw.prepare('INSERT INTO sessions (id,user_id,created_at,last_seen_at,expires_at) VALUES (?,?,?,?,?)')
      .run('session-new', 'new', '2026-01-01', '2026-01-01', '2099-01-01');
    await assert.rejects(() => restoreBackup(f.raw, f.dir, backup.id), /FOREIGN KEY constraint failed/);
    assert.equal(f.raw.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
    assert.equal(f.raw.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 1);
    assert.equal(f.raw.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.equal(f.raw.prepare('PRAGMA defer_foreign_keys').get().defer_foreign_keys, 0);
  } finally { f.close(); }
});
