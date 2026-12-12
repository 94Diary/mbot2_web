import { Link } from 'react-router-dom';
import { useSite } from '../../lib/useSite.js';
import { Icon } from '../../ui/index.js';
import { LogoMark, ThemeButton } from '../design/Brand.jsx';

const COPY = {
  login: {
    lead: 'ห้องควบคุม', accent: 'ฝูงหุ่น', tail: 'สำรวจ',
    tag: 'รันซิม Gazebo จากเว็บ ดูหุ่นหลายตัวช่วยกันหาทางออก โดยไม่ต้องพิมพ์คำสั่ง',
  },
  register: {
    lead: 'เริ่มสำรวจ', accent: 'เขาวงกต', tail: 'แรก',
    tag: 'สร้างบัญชีฟรี เพื่อเรียนบทเรียน รันซิม และเก็บประวัติภารกิจของคุณ',
  },
  welcome: {
    lead: 'อีกขั้นเดียว', accent: 'ก่อนออก', tail: 'สำรวจ',
    tag: 'ตั้งชื่อให้ทีมรู้ว่าใครกำลังคุมหุ่น ชื่อนี้ขึ้นในคอนโซลและประวัติภารกิจ',
  },
};

// พิกัดบนตาราง 80 หน่วย · เส้นทางเลี่ยงโซนข้อความ (ซ้ายกลาง) จึงไม่ทับหัวข้อ
const GRID = 'M0 40H480M0 120H480M0 200H480M0 280H480M0 360H480M0 440H480M0 520H480M40 0V560M120 0V560M200 0V560M280 0V560M360 0V560M440 0V560';
const MAIN_ROUTE = 'M40 520V440H280V360H360V120';
const BRANCH = 'M360 200H280V120';
// แถบบนจอแคบ: เส้นสั้นๆ มุมขวาบน ข้างชื่อเว็บ ไม่ทับหัวข้อ
const BAND_ROUTE = 'M12 52H60V22H108';

/** ลายเขาวงกตฝั่งซ้าย: ทางเดินจางๆ + เส้นทางของหุ่นที่วาดตัวเองครั้งเดียวตอนเปิดหน้า แล้วเป้าหมายจึงโผล่ */
function MazeTrail({ variant }) {
  const team = variant === 'login';
  return (
    <>
      <svg className="auth-map wide" viewBox="0 0 480 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <path className="auth-grid" d={GRID} />
        <path className="auth-lane" d={MAIN_ROUTE} />
        {team ? <path className="auth-lane" d={BRANCH} /> : null}
        <path className="auth-route bot1" d={MAIN_ROUTE} pathLength="1" />
        {team ? <path className="auth-route bot2" d={BRANCH} pathLength="1" /> : null}
        <rect className="auth-goal" x="346" y="106" width="28" height="28" rx="8" />
      </svg>
      <svg className="auth-map band" viewBox="0 0 144 64" aria-hidden="true" focusable="false">
        <path className="auth-lane thin" d={BAND_ROUTE} />
        <path className="auth-route bot1 thin" d={BAND_ROUTE} pathLength="1" />
        <rect className="auth-goal" x="106" y="12" width="20" height="20" rx="6" />
      </svg>
    </>
  );
}

/**
 * โครงหน้าล็อกอิน/สมัครแบบ A2 (docs/mockup/auth-a2.html)
 * ซ้าย: ชื่อเว็บ หัวข้อใหญ่ คำอธิบาย และลายเขาวงกต · ขวา: ฟอร์ม + ลิงก์กลับหน้าแรก · จอแคบ: ฝั่งซ้ายย่อเป็นแถบด้านบน
 */
export function AuthShell({ variant = 'login', children }) {
  const { site } = useSite();
  const copy = COPY[variant] ?? COPY.login;
  return (
    <div className="auth">
      <header className="auth-hero">
        <MazeTrail variant={variant} />
        <Link to="/" className="auth-brand">
          <span className="logobox"><LogoMark size={18} /></span>
          {site.title}
        </Link>
        <div className="auth-pitch">
          <p className="auth-headline">{copy.lead}<br /><em>{copy.accent}</em>{copy.tail}</p>
          <p className="auth-tag">{copy.tag}</p>
        </div>
      </header>
      <main className="auth-main">
        <nav className="auth-top" aria-label="ทางลัด">
          <Link to="/" className="auth-back"><Icon name="back" size={16} />กลับหน้าแรก</Link>
          <ThemeButton />
        </nav>
        <div className="auth-body">{children}</div>
      </main>
    </div>
  );
}
