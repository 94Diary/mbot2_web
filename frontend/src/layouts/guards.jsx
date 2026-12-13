import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { useSite } from '../lib/useSite.js';
import { Button, Gate, Skeleton } from '../ui/index.js';

function Loading() {
  return <div className="wrap page"><Skeleton height={32} width="40%" /><Skeleton height={240} /></div>;
}

export function MaintenanceGate({ children }) {
  const { site } = useSite();
  const { isAdmin, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <Loading />;
  if (site.maintenance && !isAdmin && !['/login', '/admin/login'].includes(pathname)) {
    return (
      <div className="wrap page">
        <Gate icon="set" title="เว็บปิดปรับปรุงชั่วคราว" action={<Button to="/login">เข้าสู่ระบบผู้ดูแล</Button>}>
          ทีมกำลังปรับปรุงระบบ กลับมาใหม่อีกครั้งภายหลัง
        </Gate>
      </div>
    );
  }
  return children;
}

/** Requires login and (optionally) a permission; API still checks every request. */
export function RequirePerm({ perm }) {
  const { user, loading, can } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) {
    const login = location.pathname.startsWith('/admin') ? '/admin/login' : '/login';
    const from = location.pathname + location.search + location.hash;
    return <Navigate to={login} replace state={{ from }} />;
  }
  // บัญชีใหม่ (Google หรืออีเมล) ต้องตั้งชื่อที่แสดงก่อนเข้าหน้าสมาชิกใดๆ · บังคับที่หน้าเว็บเท่านั้น (spec › หน้าตั้งชื่อที่แสดง)
  if (user.needs_display_name === true) {
    const from = location.pathname + location.search + location.hash;
    return <Navigate to="/welcome" replace state={{ from }} />;
  }
  if (perm && !can(perm)) {
    return (
      <div className="wrap page">
        <Gate icon="lock" title="ไม่มีสิทธิ์เข้าหน้านี้" action={<Button variant="primary" to="/console">ไปหน้าที่เข้าได้</Button>}>
          หน้านี้สำหรับผู้ดูแลเว็บเท่านั้น ถ้าคิดว่าควรเข้าได้ ติดต่อเจ้าของระบบ
        </Gate>
      </div>
    );
  }
  return <Outlet />;
}

/** คอนโซล: สมาชิกที่มี console.view หรือ guest (ข้อมูลตัวอย่าง) · API ยังตรวจสิทธิ์ทุกครั้ง */
export function RequireConsole() {
  const { user, loading, isTrial, trialExpired } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user && isTrial) return <Outlet />;
  if (!user) {
    const from = location.pathname + location.search + location.hash;
    return <Navigate to="/login" replace state={trialExpired ? { from, trialExpired: true } : { from }} />;
  }
  return <RequirePerm perm="console.view" />;
}
