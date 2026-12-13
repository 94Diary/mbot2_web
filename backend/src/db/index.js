import { AsyncLocalStorage } from 'node:async_hooks';
import { openPostgres } from './postgres.js';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
const USERS_DEFINITION = /CREATE TABLE IF NOT EXISTS users (\([\s\S]*?\n\));/.exec(SCHEMA)[1];
const quoteIdent = (name) => '"' + String(name).replaceAll('"', '""') + '"';

/**
 * Migration 004 for databases created before Google sign-in: SQLite cannot drop NOT NULL,
 * so the users table is rebuilt once (https://sqlite.org/lang_altertable.html#otheralter).
 */
function upgradeUsersTable(sqlite) {
  const columns = sqlite.prepare('PRAGMA table_info(users)').all();
  const passwordHash = columns.find((column) => column.name === 'password_hash');
  if (passwordHash?.notnull !== 1 && columns.some((column) => column.name === 'google_sub')) return;
  const list = columns.map((column) => quoteIdent(column.name)).join(', ');
  sqlite.exec('PRAGMA foreign_keys = OFF');
  try {
    sqlite.exec('BEGIN');
    try {
      sqlite.exec('CREATE TABLE users_new ' + USERS_DEFINITION);
      sqlite.exec('INSERT INTO users_new (' + list + ') SELECT ' + list + ' FROM users');
      sqlite.exec('DROP TABLE users');
      sqlite.exec('ALTER TABLE users_new RENAME TO users');
      sqlite.exec(`UPDATE site_settings SET value = '"open"' WHERE key = 'registration' AND value = '"invite"'`);
      if (sqlite.prepare('PRAGMA foreign_key_check').all().length) throw new Error('users rebuild broke a foreign key');
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  } finally {
    sqlite.exec('PRAGMA foreign_keys = ON');
  }
}

export function openDb(path = ':memory:') {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new DatabaseSync(path);
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  sqlite.exec(SCHEMA);
  upgradeUsersTable(sqlite);
  const additions = {
    users: {
      email_verified_at: 'TEXT',
      needs_display_name: 'INTEGER NOT NULL DEFAULT 0 CHECK (needs_display_name IN (0, 1))',
      tour_done_at: 'TEXT',
    },
    missions: {
      expected_goal_count: 'INTEGER NOT NULL DEFAULT 1 CHECK (expected_goal_count >= 1)',
      current_phase: "TEXT NOT NULL DEFAULT 'ENDED'",
      exploration_completed_at: 'TEXT',
      all_goals_found_at: 'TEXT',
    },
    mission_routes: { start_x: 'REAL', start_y: 'REAL' },
    mission_robots: {
      assigned_goal_id: 'INTEGER REFERENCES mission_goals(id)',
      reached_goal_id: 'INTEGER REFERENCES mission_goals(id)',
    },
  };
  for (const [table, definitions] of Object.entries(additions)) {
    const columns = new Set(sqlite.prepare('PRAGMA table_info(' + table + ')').all().map((column) => column.name));
    for (const [column, type] of Object.entries(definitions)) {
      if (!columns.has(column)) sqlite.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + column + ' ' + type);
    }
  }

  sqlite.exec(`
    CREATE TRIGGER IF NOT EXISTS mission_robot_goal_insert
    BEFORE INSERT ON mission_robots
    WHEN (NEW.assigned_goal_id IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM mission_goals WHERE id = NEW.assigned_goal_id AND mission_id = NEW.mission_id))
      OR (NEW.reached_goal_id IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM mission_goals WHERE id = NEW.reached_goal_id AND mission_id = NEW.mission_id))
    BEGIN SELECT RAISE(ABORT, 'goal must belong to the same mission'); END;
    CREATE TRIGGER IF NOT EXISTS mission_robot_goal_update
    BEFORE UPDATE OF mission_id, assigned_goal_id, reached_goal_id ON mission_robots
    WHEN (NEW.assigned_goal_id IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM mission_goals WHERE id = NEW.assigned_goal_id AND mission_id = NEW.mission_id))
      OR (NEW.reached_goal_id IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM mission_goals WHERE id = NEW.reached_goal_id AND mission_id = NEW.mission_id))
    BEGIN SELECT RAISE(ABORT, 'goal must belong to the same mission'); END;
  `);
  const context = new AsyncLocalStorage();
  let pending = 0;
  let tail = Promise.resolve();

  function dispatch(operation) {
    if (context.getStore() || pending === 0) return operation();
    return tail.then(() => dispatch(operation));
  }

  const db = {
    kind: 'sqlite',
    exec: (sql) => dispatch(() => sqlite.exec(sql)),
    prepare(sql) {
      return Object.fromEntries(['get', 'all', 'run'].map((method) => [
        method, (...params) => dispatch(() => sqlite.prepare(sql)[method](...params)),
      ]));
    },
    transaction(fn) {
      if (context.getStore()) return Promise.reject(new Error('Nested transactions are unsupported'));
      pending += 1;
      const result = tail.then(() => context.run(true, async () => {
        sqlite.exec('BEGIN');
        try {
          const value = await fn();
          sqlite.exec('COMMIT');
          return value;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        } finally {
          pending -= 1;
        }
      }));
      tail = result.catch(() => {});
      return result;
    },
    close() {
      return dispatch(() => sqlite.close());
    },
  };
  return db;
}

export function nowIso() {
  return new Date().toISOString();
}

export async function openConfiguredDb(config) {
  return config.databaseUrl ? openPostgres(config.databaseUrl) : openDb(config.dbPath);
}

export async function transaction(db, fn) {
  return db.transaction(fn);
}

/** Shared pager: validates page/page_size the same way for every list endpoint. */
export const PAGE_SIZES = [10, 20, 30, 50];

export function readPage(query) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.page_size === undefined ? 10 : Number(query.page_size);
  if (!Number.isInteger(page) || page < 1 || !PAGE_SIZES.includes(pageSize)) return null;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function pageResult(items, total, { page, pageSize }) {
  return { items, total, page, page_size: pageSize };
}
