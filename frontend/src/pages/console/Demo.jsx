import { useLocation } from 'react-router-dom';
import { ClipPlayer } from '../../features/console/SystemClips.jsx';
import { CLIPS } from '../../features/console/clips.js';
import { useAuth } from '../../lib/auth.jsx';
import { useSite } from '../../lib/useSite.js';
import { Button, Notice, Pill } from '../../ui/index.js';

/** หน้าเดโมหลัง guest กดรัน · ไม่ได้รันซิม ไม่เรียก API */
export function Demo() {
  const { state } = useLocation();
  const { isTrial } = useAuth();
  const { site } = useSite();
  const clip = CLIPS[0];
  return (
    <main className="wrap page">
      <div className="page-head">
        <div className="sp row wrapr" style={{ gap: 10 }}><h1>นี่คือสิ่งที่จะเกิดขึ้นเมื่อคุณรันจริง</h1><Pill tone="blue">เดโม · ไม่ได้รันซิมจริง</Pill></div>
      </div>
      <Notice tone="blue">หน้านี้เป็นตัวอย่าง คลิปด้านล่างอัดไว้ล่วงหน้า ไม่ได้เปิดซิมหรือสั่งหุ่นตัวไหนให้คุณ</Notice>
      {state?.count && state?.world ? <p>ถ้ารันจริง: หุ่น {state.count} ตัว · สนาม <span className="M">{state.world}</span></p> : null}
      <section className="card pad col" style={{ gap: 12 }}><ClipPlayer {...clip} autoPlay /></section>
      {isTrial ? <p>สมัครสมาชิกฟรีเพื่อรันซิมจริง ดูหุ่นสำรวจสด และบันทึกผลแต่ละรอบไว้ดูภายหลัง</p> : null}
      <div className="row wrapr">
        {isTrial && site.registration === 'open' ? <Button variant="primary" to="/register">สมัครสมาชิก</Button> : null}
        <Button to="/console/connect">กลับไปคอนโซล</Button>
      </div>
      {isTrial && site.registration !== 'open' ? <p className="muted small">ตอนนี้ปิดรับสมัครชั่วคราว</p> : null}
    </main>
  );
}
