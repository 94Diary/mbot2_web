// Thai names, groups and row collapsing for audit actions. Pure constants and functions: no DB, no request.
export const ACTION_LABELS = {
  'auth.failed': 'เข้าสู่ระบบไม่สำเร็จ',
  'auth.google_link': 'ผูกบัญชี Google',
  'role.change': 'เปลี่ยนบทบาท',
  'user.password': 'เปลี่ยนรหัสผ่าน',
  'user.create_owner': 'สร้างเจ้าของระบบ',
  'user.register': 'สมัครสมาชิก',
  'user.suspend': 'ระงับบัญชี',
  'user.ban': 'แบนบัญชี',
  'user.unsuspend': 'ยกเลิกการระงับ',
  'user.delete': 'ลบบัญชี',
  'invite.create': 'สร้างรหัสเชิญ',
  'settings.update': 'ตั้งค่าเว็บ',
  'backup.run': 'สำรองข้อมูล',
  'backup.test': 'ทดสอบกู้ข้อมูล',
  'backup.restore': 'กู้คืนข้อมูล',
  'lesson.trash': 'ลบบทเรียน',
  'mission.delete': 'ลบภารกิจ',
  'user.profile': 'แก้โปรไฟล์',
  'lesson.create': 'สร้างบทเรียน',
  'lesson.update': 'แก้บทเรียน',
  'lesson.publish': 'เผยแพร่บทเรียน',
  'lesson.restore': 'กู้บทเรียนคืน',
  'announce.create': 'สร้างประกาศ',
  'announce.update': 'แก้ประกาศ',
  'announce.delete': 'ลบประกาศ',
  'message.update': 'อัปเดตข้อความติดต่อ',
  'message.delete': 'ลบข้อความติดต่อ',
  'mission.save': 'บันทึกภารกิจ',
  'sim.build': 'เตรียมโค้ดหุ่น',
  'sim.start': 'เปิดซิม',
  'sim.stop': 'ปิดซิม',
  'sim.reset': 'รีเซ็ตซิม',
};

export const ACTION_GROUPS = {
  security: ['auth.failed', 'auth.google_link', 'role.change', 'user.password', 'user.create_owner'],
  users: ['user.register', 'user.suspend', 'user.ban', 'user.unsuspend', 'user.delete', 'invite.create'],
  system: ['settings.update', 'backup.run', 'backup.test', 'backup.restore', 'lesson.trash', 'mission.delete'],
};
export const GROUP_KEYS = ['important', 'security', 'users', 'system'];
export const IMPORTANT = [...ACTION_GROUPS.security, ...ACTION_GROUPS.users, ...ACTION_GROUPS.system];

/** Actions of a group key (`important` = all three), or null for an unknown key. */
export function actionsOf(group) {
  if (group === 'important') return IMPORTANT;
  return Object.hasOwn(ACTION_GROUPS, group) ? ACTION_GROUPS[group] : null;
}

export const labelOf = (action) => (Object.hasOwn(ACTION_LABELS, action) ? ACTION_LABELS[action] : 'อื่น ๆ');

export function groupOf(action) {
  return Object.keys(ACTION_GROUPS).find((key) => ACTION_GROUPS[key].includes(action)) ?? null;
}

/** The account in the trailing parentheses of an `auth.failed` summary, or null. */
export function failedAccount(summary) {
  const match = /\(([^()]*)\)\s*$/.exec(String(summary ?? ''));
  return match && match[1].trim() ? match[1].trim() : null;
}

const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

/**
 * so•••@gmail.com: enough to recognise an account. Anything that is not shaped like an email may be a password
 * typed into the wrong box (even with an @ in it), so only its first two characters are kept.
 */
export function maskAccount(account) {
  if (typeof account !== 'string' || !account.trim()) return null;
  const text = account.trim();
  const head = (value) => `${[...value].slice(0, 2).join('')}•••`;
  if (!EMAIL_SHAPE.test(text)) return head(text);
  const at = text.indexOf('@');
  return `${head(text.slice(0, at))}${text.slice(at)}`;
}

const FAILED = 'auth.failed';
const plain = (row) => ({
  id: row.id, at: row.at, first_at: row.at, label: labelOf(row.action), summary: row.summary,
  actor_name: row.actor_name ?? null, count: 1, failed: false,
});

/**
 * Rows newest -> oldest (id, at, action, summary, ip, actor_name) -> display rows.
 * Neighbouring auth.failed rows join the group when they share the account or the IP of its first row.
 * ip is only compared here and never leaves this function.
 */
export function collapseFailed(rows) {
  const out = [];
  let group = null;
  const flush = () => {
    if (!group) return;
    const accounts = new Set(group.accounts);
    const masked = group.account ? maskAccount(group.account) : null;
    const times = group.count > 1 ? `${group.count} ครั้ง` : null;
    const tail = accounts.size > 1 ? `${accounts.size} บัญชีจากที่เดียวกัน` : masked ? `บัญชี ${masked}` : null;
    out.push({
      id: group.id, at: group.at, first_at: group.first_at, label: labelOf(FAILED),
      summary: [labelOf(FAILED) + (times ? ` ${times}` : ''), tail].filter(Boolean).join(' · '),
      actor_name: null, count: group.count, failed: true,
    });
    group = null;
  };
  for (const row of rows) {
    if (row.action !== FAILED) { flush(); out.push(plain(row)); continue; }
    const account = failedAccount(row.summary);
    const joins = group && ((account && account === group.account) || (row.ip && row.ip === group.ip));
    if (!joins) {
      flush();
      group = { id: row.id, at: row.at, first_at: row.at, count: 1, account, ip: row.ip ?? null, accounts: account ? [account] : [] };
    } else {
      group.count += 1;
      group.first_at = row.at;
      if (account) group.accounts.push(account);
    }
  }
  flush();
  return out;
}
