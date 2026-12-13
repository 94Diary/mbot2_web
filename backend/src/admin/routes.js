import { Router } from 'express';
import { requirePerm } from '../auth/middleware.js';
import { PERMISSION_LABELS, ROLE_PERMISSIONS } from '../auth/permissions.js';
import { auditCsv, auditFor, listAudit } from '../db/audit.js';
import { readPage } from '../db/index.js';
import { getSettings, setSettings, validateSettings } from '../db/settings.js';
import { badRequest } from '../http.js';
import { readMissionFilter } from '../missions/routes.js';
import { listMissions, missionWorlds } from '../missions/repo.js';
import {
  createAnnouncement, deleteAnnouncement, listAnnouncements, updateAnnouncement,
} from './announcements.js';
import { activity, isRange as isActivityRange } from './activity.js';
import { GROUP_KEYS, actionsOf, groupOf, labelOf } from './actions.js';
import { dashboard, dashboardCsv, isRange } from './dashboard.js';
import { SIM_FILTERS, simUsagePeople } from './simUsage.js';
import { parseVisitsQuery, visitsCsv, visitsView } from './visits.js';
import {
  SUSPEND_DAYS, SUSPEND_REASONS, changeRole, createInvite, deleteUser, listInvites, listUsers, suspendUser,
  unsuspendUser, userDetail,
} from './users.js';

const STATUSES = ['active', 'suspended', 'banned'];
const ROLES = ['member', 'admin', 'owner'];

function pagerOr400(query) {
  const pager = readPage(query);
  if (!pager) throw badRequest('page_size ต้องเป็น 10, 20, 30 หรือ 50');
  return pager;
}

export function createAdminRouter({ db, runner, store, backupDir }) {
  const router = Router();
  router.use(requirePerm('admin.access'));

  router.get('/dashboard', requirePerm('dash.view'), async (req, res) => {
    const range = req.query.range ?? '7d';
    if (!isRange(range)) throw badRequest('ช่วงเวลาต้องเป็น 7d, 30d หรือ all');
    res.json(await dashboard(db, { range, store, runner, backupDir }));
  });
  router.get('/sim-usage', requirePerm('data.view'), async (req, res) => {
    const range = req.query.range ?? '7d';
    if (!isRange(range)) throw badRequest('ช่วงเวลาต้องเป็น 7d, 30d หรือ all');
    const filter = req.query.filter ?? '';
    if (!SIM_FILTERS.includes(filter)) throw badRequest('ตัวกรองไม่ถูกต้อง');
    res.json(await simUsagePeople(db, { range, filter, q: req.query.q }, pagerOr400({ page_size: 20, ...req.query })));
  });

  router.get('/dashboard/visits', requirePerm('dash.view'), async (req, res) => {
    res.json(await visitsView(db, parseVisitsQuery(req.query)));
  });
  router.get('/dashboard/visits/export.csv', requirePerm('dash.view'), async (req, res) => {
    const { filename, body } = await visitsCsv(db, parseVisitsQuery(req.query));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` });
    res.send(`\uFEFF${body}`);
  });
  router.get('/dashboard/export.csv', requirePerm('dash.view'), async (req, res) => {
    const range = req.query.range ?? '7d';
    if (!isRange(range)) throw badRequest('ช่วงเวลาต้องเป็น 7d, 30d หรือ all');
    const { filename, body } = await dashboardCsv(db, { range });
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` });
    res.send(`\uFEFF${body}`);
  });

  // ผู้ใช้
  router.get('/users', requirePerm('users.view'), async (req, res) => {
    const { q, role, status } = req.query;
    if (role !== undefined && !ROLES.includes(role)) throw badRequest('บทบาทไม่ถูกต้อง');
    if (status !== undefined && !STATUSES.includes(status)) throw badRequest('สถานะไม่ถูกต้อง');
    res.json((await listUsers(db, { q, role, status }, pagerOr400(req.query))));
  });
  router.get('/users/:id', requirePerm('users.view'), async (req, res) => res.json((await userDetail(db, req.params.id))));
  router.get('/suspend-options', requirePerm('users.view'), async (_req, res) => {
    res.json({ reasons: SUSPEND_REASONS, days: SUSPEND_DAYS });
  });

  router.post('/users/:id/suspend', requirePerm('users.edit'), async (req, res) => {
    const out = (await suspendUser(db, req.user, req.params.id, req.body));
    await auditFor(db, req)({ action: req.body.kind === 'ban' ? 'user.ban' : 'user.suspend', targetType: 'user',
      targetId: req.params.id, summary: `${req.body.kind === 'ban' ? 'แบน' : 'ระงับ'} ${out.before.display_name} · ${SUSPEND_REASONS[req.body.reason_code]}`,
      before: { status: out.before.status }, after: { status: out.after.status, until: out.until, note: req.body.note ?? '' } });
    res.json((await userDetail(db, req.params.id)));
  });

  router.post('/users/:id/unsuspend', requirePerm('users.edit'), async (req, res) => {
    const out = (await unsuspendUser(db, req.user, req.params.id, req.body?.reason));
    await auditFor(db, req)({ action: 'user.unsuspend', targetType: 'user', targetId: req.params.id,
      summary: `ยกเลิกการระงับ ${out.before.display_name} · ${req.body.reason.trim()}`,
      before: { status: out.before.status }, after: { status: out.after.status } });
    res.json((await userDetail(db, req.params.id)));
  });

  router.post('/users/:id/role', requirePerm('users.role'), async (req, res) => {
    const out = (await changeRole(db, req.user, req.params.id, req.body ?? {}));
    await auditFor(db, req)({ action: 'role.change', targetType: 'user', targetId: req.params.id,
      summary: `เปลี่ยนบทบาท ${out.before.display_name}`,
      before: { role: out.before.role, is_owner: out.before.is_owner }, after: { role: out.after.role, is_owner: out.after.is_owner } });
    res.json((await userDetail(db, req.params.id)));
  });

  router.delete('/users/:id', requirePerm('users.edit'), async (req, res) => {
    const out = (await deleteUser(db, req.user, req.params.id, req.body?.confirm_name));
    await auditFor(db, req)({ action: 'user.delete', targetType: 'user', targetId: req.params.id,
      summary: `ลบบัญชี ${out.before.display_name}`, before: { email: out.before.email, role: out.before.role } });
    res.status(204).end();
  });

  router.get('/invites', requirePerm('users.edit'), async (_req, res) => res.json({ items: (await listInvites(db)) }));
  router.post('/invites', requirePerm('users.edit'), async (req, res) => {
    const invite = (await createInvite(db, req.user, req.body?.role ?? 'member'));
    await auditFor(db, req)({ action: 'invite.create', targetType: 'invite', targetId: invite.code,
      summary: `สร้างรหัสเชิญ (${invite.role === 'admin' ? 'ผู้ดูแล' : 'สมาชิก'})` });
    res.status(201).json(invite);
  });

  router.get('/roles', requirePerm('users.view'), async (_req, res) => {
    const counts = (await db.prepare(`SELECT
      SUM(CASE WHEN role = 'member' THEN 1 ELSE 0 END) AS member, SUM(CASE WHEN role = 'admin' AND is_owner = 0 THEN 1 ELSE 0 END) AS admin, SUM(CASE WHEN is_owner = 1 THEN 1 ELSE 0 END) AS owner
      FROM users WHERE status != 'deleted'`).get());
    res.json({
      roles: ['guest', 'trial', 'member', 'admin', 'owner'].map((key) => ({ key, count: counts[key] ?? null, permissions: ROLE_PERMISSIONS[key] })),
      permissions: Object.entries(PERMISSION_LABELS).map(([key, label]) => ({ key, label })),
    });
  });

  // ภารกิจของทุกคน
  router.get('/missions', requirePerm('data.view'), async (req, res) => {
    const { pager, filter } = readMissionFilter(req.query);
    res.json({ ...(await listMissions(db, { ...filter, userId: req.query.user || null }, pager)), worlds: (await missionWorlds(db)) });
  });

  // ประกาศ
  router.get('/announcements', requirePerm('announce.edit'), async (_req, res) => res.json({ items: (await listAnnouncements(db)) }));
  router.post('/announcements', requirePerm('announce.edit'), async (req, res) => {
    const item = (await createAnnouncement(db, req.user, req.body));
    await auditFor(db, req)({ action: 'announce.create', targetType: 'announcement', targetId: item.id,
      summary: `สร้างประกาศ: ${item.text.slice(0, 60)}`, after: item });
    res.status(201).json(item);
  });
  router.patch('/announcements/:id', requirePerm('announce.edit'), async (req, res) => {
    const out = (await updateAnnouncement(db, Number(req.params.id), req.body ?? {}));
    await auditFor(db, req)({ action: 'announce.update', targetType: 'announcement', targetId: req.params.id,
      summary: `แก้ประกาศ: ${out.after.text.slice(0, 60)}`, before: out.before, after: out.after });
    res.json(out.after);
  });
  router.delete('/announcements/:id', requirePerm('announce.edit'), async (req, res) => {
    const before = (await deleteAnnouncement(db, Number(req.params.id)));
    await auditFor(db, req)({ action: 'announce.delete', targetType: 'announcement', targetId: req.params.id,
      summary: `ลบประกาศ: ${before.text.slice(0, 60)}`, before });
    res.status(204).end();
  });

  // ตั้งค่าเว็บ
  router.get('/settings', requirePerm('settings.edit'), async (_req, res) => res.json((await getSettings(db))));
  router.patch('/settings', requirePerm('settings.edit'), async (req, res) => {
    const fields = validateSettings(req.body);
    if (fields) throw badRequest('ค่าตั้งไม่ถูกต้อง', fields);
    const before = (await getSettings(db));
    const after = (await setSettings(db, req.body));
    const changed = Object.keys(req.body);
    await auditFor(db, req)({ action: 'settings.update', targetType: 'settings',
      summary: `ตั้งค่าเว็บ: ${changed.join(', ')}`,
      before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, after[k]])) });
    res.json(after);
  });

  router.get('/activity', requirePerm('audit.view'), async (req, res) => {
    const range = req.query.range ?? '7d';
    if (!isActivityRange(range)) throw badRequest('ช่วงเวลาต้องเป็น today, 7d หรือ all');
    res.json((await activity(db, { range, q: String(req.query.q ?? ''), actor: String(req.query.actor ?? ''),
      category: String(req.query.category ?? ''), failed: req.query.failed === '1' })));
  });

  // Audit log (อ่านอย่างเดียว)
  const auditFilter = (q) => {
    if (q.group !== undefined && !GROUP_KEYS.includes(q.group)) throw badRequest('กลุ่มไม่ถูกต้อง');
    return { actor: q.actor, action: q.action, q: q.q, from: q.from, to: q.to, actions: q.group ? actionsOf(q.group) : undefined };
  };
  router.get('/audit', requirePerm('audit.view'), async (req, res) => {
    const page = await listAudit(db, auditFilter(req.query), pagerOr400(req.query));
    res.json({ ...page, items: page.items.map((a) => ({ ...a, label: labelOf(a.action), group: groupOf(a.action) })) });
  });
  router.get('/audit/export.csv', requirePerm('audit.view'), async (req, res) => {
    const body = await auditCsv(db, auditFilter(req.query));
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="audit-log.csv"' });
    res.send(`\uFEFF${body}`);
  });

  return router;
}
