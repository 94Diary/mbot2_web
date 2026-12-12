// สร้างเจ้าของระบบคนแรก: npm run create-owner -- --email a@b.c --name "ชื่อ"
// รหัสผ่านอ่านจาก stdin (ไม่ใส่ใน argument เพื่อไม่ให้ค้างใน shell history)
import { loadEnvFile } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { MIN_PASSWORD_LENGTH } from '../src/auth/passwords.js';
import { DISPLAY_NAME_ERROR, EMAIL_RE, createUser, findUserByEmail, validateDisplayName } from '../src/auth/users.js';
import { readConfig } from '../src/config/security.js';
import { writeAudit } from '../src/db/audit.js';
import { openConfiguredDb } from '../src/db/index.js';
import { assertSchemaCurrent } from '../src/db/postgres.js';

try { loadEnvFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
if (!values.email || !EMAIL_RE.test(values.email) || !values.name) {
  console.error('ใช้: npm run create-owner -- --email you@example.com --name "ชื่อที่แสดง"');
  process.exit(1);
}
// Same rule as PATCH /me; the collapsed value is what gets stored.
const displayName = validateDisplayName(values.name);
if (displayName === null) {
  console.error(DISPLAY_NAME_ERROR);
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const password = (await rl.question(`รหัสผ่าน (อย่างน้อย ${MIN_PASSWORD_LENGTH} ตัว): `)).trim();
rl.close();
if (password.length < MIN_PASSWORD_LENGTH) {
  console.error('รหัสผ่านสั้นเกินไป');
  process.exit(1);
}

const db = await openConfiguredDb(readConfig(process.env));
await assertSchemaCurrent(db);
if (await findUserByEmail(db, values.email)) {
  console.error('อีเมลนี้มีบัญชีอยู่แล้ว');
  process.exit(1);
}
const user = await createUser(db, { email: values.email, displayName, password, role: 'admin', isOwner: true });
await writeAudit(db, { action: 'user.create_owner', targetType: 'user', targetId: user.id, summary: `สร้างเจ้าของระบบ ${user.display_name} จาก CLI` });
console.log(`สร้างเจ้าของระบบแล้ว: ${user.email}`);
await db.close();
