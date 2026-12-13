import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import { Pool, types } from 'pg';

// IDs in this schema are int4; COUNT results arrive as int8.
types.setTypeParser(20, (value) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new RangeError('Database integer exceeds safe range');
  return number;
});

const IDENTITY_TABLES = new Set([
  'suspensions', 'missions', 'announcements', 'audit_log', 'lessons',
  'contact_messages', 'consent_records', 'backups',
  'mission_goals', 'mission_routes', 'route_runs', 'mission_phase_events',
]);

export function postgresSql(sql) {
  let parameter = 0;
  return sql.replace(
    /'(?:''|[^'])*'|"(?:""|[^"])*"|--[^\n]*|\/\*[\s\S]*?\*\/|\?|\bLIKE\b/gi,
    (token) => token === '?' ? '$' + (++parameter) : /^LIKE$/i.test(token) ? 'ILIKE' : token,
  );
}

async function hasColumn(db, table, column) {
  const { rows } = await db.query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`, [table, column]);
  return rows.length > 0;
}

/**
 * Refuses to start on a Postgres schema that predates migration 004 or 005. Kept out of openPostgres
 * so the test harness and the migration step can still connect before they are applied.
 */
export async function assertSchemaCurrent(db) {
  if (db.kind !== 'postgres') return;
  if (!(await hasColumn(db, 'users', 'google_sub'))) {
    throw new Error('ฐานข้อมูล Supabase ยังไม่มีคอลัมน์ users.google_sub: ต้องรัน migration 004 ก่อน (backend/migrations/postgres/004_google_login.sql)');
  }
  if (!(await hasColumn(db, 'users', 'needs_display_name')) || !(await hasColumn(db, 'email_signups', 'token_hash'))) {
    throw new Error('ฐานข้อมูล Supabase ยังไม่มีส่วนของการสมัครด้วยอีเมล: ต้องรัน migration 005 ก่อน (backend/migrations/postgres/005_email_signup.sql)');
  }
  if (!(await hasColumn(db, 'daily_visits', 'trials'))) {
    throw new Error('ฐานข้อมูล Supabase ยังไม่มีตาราง daily_visits: ต้องรัน migration 006 ก่อน (backend/migrations/postgres/006_daily_visits.sql)');
  }
  if (!(await hasColumn(db, 'users', 'tour_done_at'))) {
    throw new Error('ฐานข้อมูล Supabase ยังไม่มีคอลัมน์ users.tour_done_at: ต้องรัน migration 007 ก่อน (backend/migrations/postgres/007_tour_done.sql)');
  }
}

export async function openPostgres(connectionString, { schema = 'mbot2' } = {}) {
  if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error('Invalid database schema');
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL must use PostgreSQL');
  // Keep the verified TLS configuration authoritative over URL ssl parameters.
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(key);
  if (url.hostname.endsWith('.pooler.supabase.com') && url.port === '6543') {
    throw new Error('Use the Supabase Session pooler on port 5432 for this backend');
  }
  const pool = new Pool({
    connectionString: url.toString(),
    max: 5,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    ssl: {
      ca: readFileSync(new URL('./certs/supabase-ca.crt', import.meta.url), 'utf8'),
      rejectUnauthorized: true,
    },
  });
  pool.on('error', (error) => console.error('PostgreSQL idle connection failed:', error.code));
  const context = new AsyncLocalStorage();
  const initialized = new WeakSet();

  async function withConnection(fn) {
    const active = context.getStore();
    if (active) return fn(active);
    const client = await pool.connect();
    try {
      if (!initialized.has(client)) {
        await client.query('SET search_path TO ' + schema + ', pg_catalog');
        initialized.add(client);
      }
      return await fn(client);
    } finally {
      client.release();
    }
  }

  const db = {
    kind: 'postgres',
    query(sql, params = []) {
      return withConnection((client) => client.query(sql, params));
    },
    exec(sql) {
      return db.query(sql);
    },
    prepare(sql) {
      const converted = postgresSql(sql);
      return {
        async get(...params) {
          return (await db.query(converted, params)).rows[0];
        },
        async all(...params) {
          return (await db.query(converted, params)).rows;
        },
        async run(...params) {
          const insert = /^\s*INSERT\s+INTO\s+(?:mbot2\.)?([a-z_]+)/i.exec(converted);
          const returning = insert && IDENTITY_TABLES.has(insert[1].toLowerCase()) && !/\bRETURNING\b/i.test(converted);
          const query = returning ? converted.replace(/;\s*$/, '') + ' RETURNING id' : converted;
          const result = await db.query(query, params);
          return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id };
        },
      };
    },
    async transaction(fn) {
      if (context.getStore()) throw new Error('Nested transactions are unsupported');
      return withConnection(async (client) => {
        await client.query('BEGIN');
        try {
          const result = await context.run(client, fn);
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      });
    },
    async close() {
      await pool.end();
    },
  };
  try {
    const result = await db.query('SELECT count(*) AS count FROM information_schema.tables WHERE table_schema = $1', [schema]);
    if (result.rows[0].count < 20) throw new Error('Supabase schema is missing tables; apply migrations first');
    return db;
  } catch (error) {
    await pool.end();
    throw error;
  }
}
