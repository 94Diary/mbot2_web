import { useSite } from '../../lib/useSite.js';
import { Button, Gate } from '../../ui/index.js';

/** หน้าสำหรับสมาชิกที่ guest เปิด · ไม่เรียก API */
export function TrialGate({ title = 'ประวัติสำหรับสมาชิก', children = 'สมัครสมาชิกเพื่อบันทึกภารกิจและดูย้อนหลัง' }) {
  const { site } = useSite();
  return (
    <main className="wrap page">
      <Gate icon="lock" title={title}
        action={site.registration === 'open' ? <Button variant="primary" to="/register">สมัครสมาชิก</Button> : <Button to="/console/connect">กลับไปหน้าเชื่อมหุ่น</Button>}>
        {children}
      </Gate>
    </main>
  );
}
