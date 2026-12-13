import { statfsSync } from 'node:fs';
import { listBackups } from './backups.js';

export const BACKUP_MAX_AGE_HOURS = 26;
export const DISK_WARN_FREE_RATIO = 0.15;
export const DISK_BAD_FREE_RATIO = 0.05;

const startedAt = Date.now();
const HOUR_MS = 3600000;
const SIM_TEXT = { idle: 'ไม่มีซิมรันอยู่', building: 'กำลัง build', launching: 'กำลังเปิดซิม', running: 'ซิมกำลังวิ่ง',
  resetting: 'กำลังรีเซ็ต', stopping: 'กำลังหยุด' };

function diskInfo(dir) {
  try {
    const s = statfsSync(dir);
    return { free_bytes: s.bavail * s.bsize, total_bytes: s.blocks * s.bsize };
  } catch {
    return null;
  }
}

async function databaseInfo(db) {
  try {
    if (db.kind === 'postgres') {
      return { ok: (await db.query('SELECT 1 AS ok')).rows[0].ok === 1,
        size_bytes: Number((await db.query('SELECT pg_database_size(current_database()) AS n')).rows[0].n) };
    }
    return { ok: (await db.prepare('PRAGMA quick_check').get()).quick_check === 'ok',
      size_bytes: (await db.prepare('PRAGMA page_count').get()).page_count * (await db.prepare('PRAGMA page_size').get()).page_size };
  } catch {
    return { ok: false, size_bytes: null };
  }
}

/** Raw readings shared by /admin/system and /admin/dashboard. */
export async function systemSnapshot({ db, store, runner, backupDir }) {
  const [database, backups] = await Promise.all([databaseInfo(db), listBackups(db)]);
  return {
    server: { ok: true, uptime_s: Math.round((Date.now() - startedAt) / 1000), node: process.version, pid: process.pid },
    database,
    disk: diskInfo(backupDir),
    ros: store.health(),
    sim: runner.state(),
    backup: backups.find((b) => b.kind !== 'pre-restore') ?? null,
  };
}

function bytes(n) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(v < 10 && i ? 1 : 0)} ${units[i]}`;
}

function duration(seconds) {
  if (seconds < 3600) return `${Math.floor(seconds / 60)} นาที`;
  return seconds < 86400 ? `${Math.floor(seconds / 3600)} ชม.` : `${Math.floor(seconds / 86400)} วัน`;
}

function ago(ms) {
  if (ms < 60000) return 'เมื่อสักครู่';
  return ms < HOUR_MS ? `${Math.floor(ms / 60000)} นาทีที่แล้ว` : `${Math.floor(ms / HOUR_MS)} ชม. ที่แล้ว`;
}

function backupItem(backup, now) {
  if (!backup) return { status: 'warn', text: 'ยังไม่เคยสำรองข้อมูล' };
  if (!backup.ok) return { status: 'bad', text: 'รอบล่าสุดล้มเหลว' };
  const age = now - new Date(backup.at).getTime();
  if (age >= BACKUP_MAX_AGE_HOURS * HOUR_MS) return { status: 'warn', text: `ล่าสุด ${Math.floor(age / HOUR_MS)} ชม. ที่แล้ว (เกิน ${BACKUP_MAX_AGE_HOURS} ชม.)` };
  return { status: 'ok', text: `ล่าสุด ${ago(age)} · สำเร็จ` };
}

function diskItem(disk) {
  if (!disk || !(disk.total_bytes > 0)) return { status: 'warn', text: 'อ่านพื้นที่ดิสก์ไม่ได้' };
  const ratio = disk.free_bytes / disk.total_bytes;
  const percent = Math.round(ratio * 100);
  if (ratio <= DISK_BAD_FREE_RATIO) return { status: 'bad', text: `ว่างเหลือ ${percent}% (${bytes(disk.free_bytes)})` };
  if (ratio <= DISK_WARN_FREE_RATIO) return { status: 'warn', text: `ว่างเหลือ ${percent}% (${bytes(disk.free_bytes)})` };
  return { status: 'ok', text: `ว่าง ${bytes(disk.free_bytes)} จาก ${bytes(disk.total_bytes)} (${percent}%)` };
}

function rosItem(ros) {
  if (!ros.ros_node_running) {
    return { status: 'bad', text: ros.ros_error ? `ยังไม่เชื่อม: ${String(ros.ros_error).slice(0, 120)}` : 'ยังไม่เชื่อม' };
  }
  return { status: 'ok', text: ros.team_state_fresh ? 'เชื่อมแล้ว · ได้ข้อมูลทีมสด' : 'เชื่อมแล้ว · ยังไม่มีข้อมูลทีม' };
}

function simItem(sim) {
  if (sim.error) return { status: 'warn', text: `ล้มล่าสุด: ${sim.error.code ?? 'UNKNOWN'}` };
  return { status: 'ok', text: `${SIM_TEXT[sim.state] ?? sim.state}${sim.world ? ` · ${sim.world}` : ''}` };
}

/** Six traffic-light items in a fixed order; the only place thresholds and Thai texts live. */
export function healthItems(snapshot, { now = Date.now(), dbKind = 'sqlite' } = {}) {
  const { server, database } = snapshot;
  return [
    { key: 'server', label: 'เซิร์ฟเวอร์', status: 'ok', text: `ทำงาน ${duration(server.uptime_s)} · Node ${server.node}` },
    { key: 'database', label: 'ฐานข้อมูล', ...(database.ok
      ? { status: 'ok', text: `${dbKind === 'postgres' ? 'Postgres' : 'SQLite'} · ${bytes(database.size_bytes)}` }
      : { status: 'bad', text: 'ตรวจฐานข้อมูลไม่ผ่าน' }) },
    { key: 'backup', label: 'สำรองข้อมูล', ...backupItem(snapshot.backup, now) },
    { key: 'disk', label: 'ดิสก์', ...diskItem(snapshot.disk) },
    { key: 'ros', label: 'ROS', ...rosItem(snapshot.ros) },
    { key: 'sim', label: 'ซิม', ...simItem(snapshot.sim) },
  ];
}
