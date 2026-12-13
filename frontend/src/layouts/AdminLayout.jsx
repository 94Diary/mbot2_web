import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ROLE_LABEL, roleOf, useAuth } from '../lib/auth.jsx';
import { Button, Icon, Pill } from '../ui/index.js';

const GROUPS = [
  ['ภาพรวม', [['/admin', 'stats', 'Dashboard', 'dash.view', true], ['/admin/system', 'wifi', 'สถานะระบบ', 'dash.view']]],
  ['เนื้อหา', [['/admin/lessons', 'doc', 'บทเรียน', 'content.edit'], ['/admin/announcements', 'mega', 'ประกาศ', 'announce.edit']]],
  ['ผู้ใช้และข้อมูล', [
    ['/admin/users', 'users', 'ผู้ใช้', 'users.view'],
    ['/admin/roles', 'shield', 'บทบาทและสิทธิ์', 'users.view'],
    ['/admin/missions', 'map', 'ภารกิจและข้อมูล', 'data.view'],
    ['/admin/sim-usage', 'bot', 'การใช้ซิมรายคน', 'data.view'],
    ['/admin/messages', 'mail', 'ข้อความติดต่อ', 'users.view'],
  ]],
  ['ระบบ', [
    ['/admin/machine', 'plug', 'เครื่องรันซิม', 'settings.edit'],
    ['/admin/settings', 'set', 'ตั้งค่าเว็บ', 'settings.edit'],
    ['/admin/backups', 'db', 'สำรองข้อมูล', 'backup.run'],
    ['/admin/audit', 'log', 'Audit log', 'audit.view'],
  ]],
];

export function AdminLayout() {
  const { user, can } = useAuth();
  // เมนูเปิดค้างได้เฉพาะหน้าที่กดเปิด · ไปหน้าอื่นแล้วปิดเอง (ไม่ต้องใช้ effect)
  const [openAt, setOpenAt] = useState(null);
  const { pathname } = useLocation();
  const open = openAt === pathname;
  return (
    <div className="adm">
      <nav className={`side ${open ? 'open' : ''}`} aria-label="เมนูหลังบ้าน">
        {GROUPS.map(([group, items]) => {
          const visible = items.filter(([, , , perm]) => can(perm));
          if (!visible.length) return null;
          return (
            <div key={group} className="col" style={{ gap: 2 }}>
              <div className="grp">{group}</div>
              {visible.map(([to, icon, label, , end]) => (
                <NavLink key={to} to={to} end={end} onClick={() => setOpenAt(null)}><Icon name={icon} size={18} />{label}</NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="amain">
        <div className="abody">
          <div className="side-toggle"><Button size="sm" icon="menu" onClick={() => setOpenAt(open ? null : pathname)}>เมนูหลังบ้าน</Button></div>
          <div className="row wrapr" style={{ gap: 8, marginBottom: 16 }}>
            <Pill tone="orange">{ROLE_LABEL[roleOf(user)]}</Pill>
            <span className="small muted">{user.display_name}</span>
            <span className="sp" />
            <Button size="sm" icon="key" to="/account">เปลี่ยนรหัสผ่าน</Button>
          </div>
          <Outlet />
        </div>
      </div>
    </div>
  );
}
