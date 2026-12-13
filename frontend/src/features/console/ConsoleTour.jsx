import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { SIM_ACTIVE, useTelemetry } from '../../lib/telemetry.jsx';
import { Button, Modal, Tour } from '../../ui/index.js';
import { TOUR_STEPS } from './consoleTour.js';

const KEY = 'mbot2.tour_done';
const START = '/console/connect';

const guestSeen = () => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } };
const guestMark = () => { try { sessionStorage.setItem(KEY, '1'); } catch { /* ไม่มี sessionStorage: ถามใหม่รอบหน้า */ } };

/** ทัวร์คอนโซล: ถามครั้งแรกที่หน้าเชื่อมหุ่น · ปุ่ม "ดูทัวร์อีกครั้ง" เริ่มได้ทุกหน้า · จบทุกแบบกลับ /console/connect */
export function ConsoleTour() {
  const { user, isTrial, markTourDone } = useAuth();
  const { sim, connection } = useTelemetry();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [phase, setPhase] = useState('idle');
  const [dismissed, setDismissed] = useState(false);
  const replay = useRef(false);
  const here = useRef(pathname);
  useEffect(() => { here.current = pathname; }, [pathname]);

  const seen = isTrial ? guestSeen() : user ? user.tour_done_at !== null : true;
  const asking = (phase === 'idle' && !dismissed && pathname === START && !seen
    && !SIM_ACTIVE.has(sim.state) && connection !== 'connecting');

  const record = useCallback(() => {
    if (replay.current) return;
    if (isTrial) guestMark();
    else if (user) markTourDone().catch(() => {});
  }, [isTrial, user, markTourDone]);

  const skipAsk = () => { record(); setDismissed(true); setPhase('idle'); };
  const startTour = () => { setDismissed(true); setPhase('tour'); };
  const close = useCallback(() => {
    record();
    replay.current = false;
    setDismissed(true);
    setPhase('idle');
    navigate(START);
  }, [record, navigate]);
  const onStep = useCallback((step) => { if (step.page && step.page !== here.current) navigate(step.page); }, [navigate]);

  return (
    <>
      <Button size="sm" icon="info" onClick={() => { replay.current = true; setPhase('tour'); }}>ดูทัวร์อีกครั้ง</Button>
      {asking ? (
        <Modal title="ให้พาดูคอนโซลไหม" onClose={skipAsk} actions={(
          <>
            <Button onClick={skipAsk}>ข้าม</Button>
            <Button variant="primary" onClick={startTour}>เริ่มสอน</Button>
          </>
        )}>
          <p className="muted">ใช้เวลาไม่ถึง 1 นาที จะพาดูทีละส่วนว่าแต่ละปุ่มทำอะไร</p>
        </Modal>
      ) : null}
      {phase === 'tour' ? <Tour steps={TOUR_STEPS} onStep={onStep} onClose={close} /> : null}
    </>
  );
}
