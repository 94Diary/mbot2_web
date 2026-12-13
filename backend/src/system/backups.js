import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { nowIso, transaction } from '../db/index.js';
import { conflict, notFound } from '../http.js';

const KEEP_DAYS = 30;
const DAY_MS = 86400000;
// Exclude append-only audit history, active sessions, consent evidence and backup history.
export const RESTORE_TABLES = [
  'users', 'suspensions', 'invites', 'missions', 'mission_goals', 'mission_routes', 'route_runs',
  'mission_phase_events', 'mission_robots', 'user_robot_prefs', 'announcements',
  'site_settings', 'lessons', 'lesson_progress', 'lesson_views', 'contact_messages',
  'daily_visits',
];
// Tables that older backups lack; restoring such a backup leaves them empty.
const OPTIONAL_TABLES = new Set(['mission_goals', 'mission_routes', 'route_runs', 'mission_phase_events', 'daily_visits']);
const LEGACY_COLUMN_DEFAULTS = {
  users: { google_sub: null, email_verified_at: null, needs_display_name: 0, tour_done_at: null },
  missions: { expected_goal_count: 1, current_phase: 'ENDED', exploration_completed_at: null, all_goals_found_at: null },
  mission_robots: { assigned_goal_id: null, reached_goal_id: null },
  mission_routes: { start_x: null, start_y: null },
};
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const sqlString = (text) => `'${String(text).replaceAll("'", "''")}'`;
const ident = (name) => `"${String(name).replaceAll('"', '""')}"`;
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const parseBackup = (b) => ({ ...b, ok: Boolean(b.ok),
  restore_test_result: b.restore_test_result && JSON.parse(b.restore_test_result) });

export async function listBackups(db) {
  return (await db.prepare('SELECT * FROM backups ORDER BY id DESC LIMIT 100').all()).map(parseBackup);
}
export async function getBackup(db, id) {
  const row = await db.prepare('SELECT * FROM backups WHERE id = ?').get(id);
  if (!row) throw notFound('ไม่พบรอบสำรองนี้');
  return parseBackup(row);
}

async function pgColumns(db, table) {
  return (await db.query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position`, [table])).rows.map((c) => c.column_name);
}

async function tableColumns(db, table) {
  return db.kind === 'postgres' ? pgColumns(db, table)
    : (await db.prepare(`PRAGMA table_info(${ident(table)})`).all()).map((c) => c.name);
}

async function logicalSnapshot(db) {
  return transaction(db, async () => {
    await db.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const tables = {};
    for (const table of RESTORE_TABLES) {
      tables[table] = { columns: await pgColumns(db, table), rows: await db.prepare(`SELECT * FROM ${ident(table)}`).all() };
    }
    const payload = { format: 'mbot2-postgres-v1', at: nowIso(), tables };
    return { ...payload, sha256: digest(payload) };
  });
}

/** Pending email sign-ups are short-lived and never backed up (docs/data-model.md "email_signups"). */
function dropPendingSignups(path) {
  const copy = new DatabaseSync(path);
  try {
    if (copy.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'email_signups'").get()) {
      copy.exec('DELETE FROM email_signups');
      copy.exec('VACUUM');
    }
  } finally { copy.close(); }
}

/** SQLite online copy or a consistent PostgreSQL logical snapshot. */
export async function createBackup(db, dir, kind = 'manual') {
  mkdirSync(dir, { recursive: true });
  const file = `mbot2-${stamp()}-${kind}-${Math.random().toString(36).slice(2, 6)}.${db.kind === 'postgres' ? 'json' : 'db'}`;
  const path = join(dir, file);
  try {
    if (db.kind === 'postgres') writeFileSync(path, JSON.stringify(await logicalSnapshot(db)), { flag: 'wx', mode: 0o600 });
    else {
      await db.exec(`VACUUM INTO ${sqlString(path)}`);
      dropPendingSignups(path);
    }
    const { lastInsertRowid } = await db.prepare('INSERT INTO backups (at, kind, file, size_bytes, ok) VALUES (?, ?, ?, ?, 1)')
      .run(nowIso(), kind, file, statSync(path).size);
    return getBackup(db, Number(lastInsertRowid));
  } catch (error) {
    const { lastInsertRowid } = await db.prepare('INSERT INTO backups (at, kind, file, ok, error) VALUES (?, ?, ?, 0, ?)')
      .run(nowIso(), kind, file, String(error.message).slice(0, 300));
    return getBackup(db, Number(lastInsertRowid));
  }
}
async function backupPath(db, dir, id) {
  const backup = await getBackup(db, id);
  if (!backup.ok) throw conflict('BACKUP_FAILED', 'รอบสำรองนี้ไม่สำเร็จ ใช้กู้ไม่ได้');
  if (!backup.file || basename(backup.file) !== backup.file) throw conflict('INVALID_BACKUP', 'ชื่อไฟล์สำรองไม่ถูกต้อง');
  const path = join(dir, backup.file);
  if (!existsSync(path)) throw conflict('FILE_MISSING', 'ไม่พบไฟล์สำรองในเครื่องแล้ว');
  return { backup, path };
}
async function readSnapshot(db, path) {
  let snapshot;
  try {
    const source = readFileSync(path);
    if (source.subarray(0, 16).toString('utf8') === 'SQLite format 3\0') {
      // Backups created before switching providers remain usable after migration.
      const copy = new DatabaseSync(path, { readOnly: true });
      try {
        if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('integrity');
        const tables = {};
        for (const table of RESTORE_TABLES) {
          const columns = copy.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
          if (columns.length) tables[table] = { columns, rows: copy.prepare(`SELECT * FROM ${ident(table)}`).all() };
        }
        const payload = { format: 'mbot2-postgres-v1', at: nowIso(), tables };
        snapshot = { ...payload, sha256: digest(payload) };
      } finally { copy.close(); }
    } else snapshot = JSON.parse(source.toString('utf8'));
    const { sha256, ...payload } = snapshot;
    if (snapshot.format !== 'mbot2-postgres-v1' || sha256 !== digest(payload)) throw new Error('checksum');
    // Authenticate the original bytes' structure before introducing migration defaults.
    if (!snapshot.tables || typeof snapshot.tables !== 'object' || Array.isArray(snapshot.tables)) throw new Error('tables');
    if (Object.keys(snapshot.tables).some((t) => !RESTORE_TABLES.includes(t))) throw new Error('tables');
    const normalized = {};
    for (const table of RESTORE_TABLES) {
      const columns = await tableColumns(db, table);
      if (!columns.length) throw new Error('live schema');
      const data = snapshot.tables[table];
      if (!data) {
        if (!OPTIONAL_TABLES.has(table)) throw new Error('missing table');
        normalized[table] = { columns, rows: [] };
        continue;
      }
      if (!Array.isArray(data.columns) || !Array.isArray(data.rows) ||
          new Set(data.columns).size !== data.columns.length ||
          data.columns.some((c) => !columns.includes(c))) throw new Error('schema');
      const defaults = LEGACY_COLUMN_DEFAULTS[table] ?? {};
      const missing = columns.filter((c) => !data.columns.includes(c));
      if (missing.some((c) => !Object.hasOwn(defaults, c))) throw new Error('schema');
      for (const row of data.rows) {
        if (!row || typeof row !== 'object' || Array.isArray(row) ||
            JSON.stringify(Object.keys(row).sort()) !== JSON.stringify([...data.columns].sort())) throw new Error('row');
      }
      normalized[table] = { columns, rows: data.rows.map((row) =>
        Object.fromEntries(columns.map((column) => [column, Object.hasOwn(row, column) ? row[column] : defaults[column]]))) };
    }
    snapshot = { ...snapshot, tables: normalized };
  } catch {
    throw conflict('INVALID_BACKUP', 'ไฟล์สำรองเสียหาย หรือโครงสร้างตารางไม่ตรงกับฐานข้อมูลปัจจุบัน');
  }
  return snapshot;
}

// Retain users until their dependants are removed; sessions are intentionally preserved.
async function applySnapshot(db, snapshot, dryRun = false) {
  const rolledBack = new Error('restore validation complete');
  try {
    await transaction(db, async () => {
      await db.exec(`LOCK TABLE ${[...RESTORE_TABLES, 'sessions'].map(ident).join(', ')} IN EXCLUSIVE MODE`);
      const ids = new Set(snapshot.tables.users.rows.map((r) => r.id));
      const sessions = await db.prepare('SELECT DISTINCT user_id FROM sessions').all();
      if (sessions.some((s) => !ids.has(s.user_id))) {
        throw conflict('RESTORE_SESSION_CONFLICT', 'มีเซสชันของผู้ใช้ที่ไม่มีในไฟล์สำรอง จึงยังไม่กู้คืนข้อมูล');
      }
      for (const table of [...RESTORE_TABLES].reverse()) {
        if (table !== 'users') await db.exec(`DELETE FROM ${ident(table)}`);
      }
      const currentUsers = await db.prepare('SELECT id FROM users').all();
      for (const user of currentUsers) if (!ids.has(user.id)) await db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
      for (const table of RESTORE_TABLES) {
        const { columns, rows } = snapshot.tables[table];
        const list = columns.map(ident).join(', ');
        const update = table === 'users' ? ` ON CONFLICT (id) DO UPDATE SET ${columns.filter((c) => c !== 'id').map((c) => `${ident(c)} = EXCLUDED.${ident(c)}`).join(', ')}` : '';
        for (const row of rows) {
          await db.prepare(`INSERT INTO ${ident(table)} (${list}) VALUES (${columns.map(() => '?').join(', ')})${update}`)
            .run(...columns.map((c) => row[c]));
        }
      }
      if (dryRun) throw rolledBack;
      // Never rewind sequences: setval is not rolled back if a later operation fails.
      for (const table of RESTORE_TABLES) {
        if (!snapshot.tables[table].columns.includes('id') || table === 'users') continue;
        const { rows } = await db.query('SELECT pg_get_serial_sequence($1, $2) AS seq', [table, 'id']);
        const seq = rows[0]?.seq;
        if (!seq) continue;
        await db.query(`SELECT setval($1::regclass, GREATEST(
          (SELECT COALESCE(MAX(id), 0) + 1 FROM ${ident(table)}),
          (SELECT last_value FROM ${seq.split('.').map((part) => ident(part.replaceAll('"', ''))).join('.')})), false)`, [seq]);
      }
    });
  } catch (error) {
    if (error !== rolledBack) throw error;
  }
}

/** Validate the copy without leaving changes in the live database. */
export async function testRestore(db, dir, id) {
  const { path } = await backupPath(db, dir, id);
  let result;
  if (db.kind === 'postgres') {
    const snapshot = await readSnapshot(db, path);
    await applySnapshot(db, snapshot, true);
    result = { ok: true, integrity: 'ok', ...Object.fromEntries(['users', 'missions', 'lessons'].map((t) => [t, snapshot.tables[t].rows.length])) };
  } else {
    const copy = new DatabaseSync(path, { readOnly: true });
    try {
      const integrity = copy.prepare('PRAGMA integrity_check').get().integrity_check;
      const count = (table) => copy.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
      result = { ok: integrity === 'ok', integrity, users: count('users'), missions: count('missions'), lessons: count('lessons') };
    } finally { copy.close(); }
  }
  await db.prepare('UPDATE backups SET restore_tested_at = ?, restore_test_result = ? WHERE id = ?').run(nowIso(), JSON.stringify(result), id);
  return result;
}
export async function restoreBackup(db, dir, id) {
  const { backup, path } = await backupPath(db, dir, id);
  const snapshot = await readSnapshot(db, path);
  const safety = await createBackup(db, dir, 'pre-restore');
  if (!safety.ok) throw conflict('BACKUP_FAILED', 'สำรองข้อมูลปัจจุบันก่อนกู้ไม่สำเร็จ จึงยังไม่กู้คืน');
  if (db.kind === 'postgres') await applySnapshot(db, snapshot);
  else {
    await transaction(db, async () => {
      // Scoped to this transaction and reset by COMMIT/ROLLBACK; concurrent work
      // never sees foreign-key enforcement disabled on the shared connection.
      await db.exec('PRAGMA defer_foreign_keys = ON');
      for (const table of [...RESTORE_TABLES].reverse()) await db.exec(`DELETE FROM ${ident(table)}`);
      for (const table of RESTORE_TABLES) {
        const { columns, rows } = snapshot.tables[table];
        const sql = `INSERT INTO ${ident(table)} (${columns.map(ident).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
        for (const row of rows) await db.prepare(sql).run(...columns.map((column) => row[column]));
      }
    });
  }
  return { restored: backup, safety };
}
export async function pruneBackups(db, dir, now = Date.now()) {
  const cutoff = new Date(now - KEEP_DAYS * DAY_MS).toISOString();
  const newestOk = (await db.prepare('SELECT id FROM backups WHERE ok = 1 ORDER BY id DESC LIMIT 1').get())?.id;
  const old = await db.prepare('SELECT id, file FROM backups WHERE at < ? AND id <> ?').all(cutoff, newestOk ?? -1);
  for (const row of old) {
    if (row.file && basename(row.file) === row.file) rmSync(join(dir, row.file), { force: true });
    await db.prepare('DELETE FROM backups WHERE id = ?').run(row.id);
  }
  return old.length;
}
/** Daily automatic backup at 03:00 Bangkok time; returns a synchronous stop function. */
export function scheduleDailyBackup(db, dir, { hour = 3, onRun = () => {} } = {}) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const bangkok = new Date(Date.now() + 7 * 3600000);
      if (bangkok.getUTCHours() < hour) return;
      const today = bangkok.toISOString().slice(0, 10);
      const rows = await db.prepare("SELECT at FROM backups WHERE kind = 'auto' AND ok = 1").all();
      if (rows.some((r) => new Date(new Date(r.at).getTime() + 7 * 3600000).toISOString().slice(0, 10) === today)) return;
      await onRun(await createBackup(db, dir, 'auto'));
      await pruneBackups(db, dir);
    } catch (error) {
      console.error('Daily backup failed:', error);
    } finally { running = false; }
  };
  const timer = setInterval(tick, 10 * 60 * 1000);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
