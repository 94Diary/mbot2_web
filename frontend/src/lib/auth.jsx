import { createContext, useContext } from 'react';

// context + hook ของการเข้าสู่ระบบ · ตัว provider อยู่ที่ AuthProvider.jsx (แยกไฟล์ให้ fast refresh ทำงาน แบบ useSite.js/site.jsx)
export const AuthContext = createContext(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

export const ROLE_LABEL = { member: 'สมาชิก', admin: 'ผู้ดูแล', owner: 'เจ้าของระบบ', guest: 'ผู้เยี่ยมชม', trial: 'ผู้ทดลองใช้ (guest)' };

export function roleOf(user) {
  if (!user) return 'guest';
  if (user.role === 'admin') return user.is_owner ? 'owner' : 'admin';
  return 'member';
}
