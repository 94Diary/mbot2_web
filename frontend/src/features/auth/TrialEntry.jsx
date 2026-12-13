import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { useSite } from '../../lib/useSite.js';
import { Button, Notice } from '../../ui/index.js';

/** ปุ่ม "ลองใช้แบบ guest" ใต้ฟอร์ม login/register · session 2 ชม. ไม่มีบัญชี รันซิมจริงไม่ได้ */
export function TrialEntry() {
  const { startTrial, refresh } = useAuth();
  const { site } = useSite();
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  if (site.maintenance) return null;
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await startTrial();
      navigate('/console/connect');
    } catch (err) {
      if (err.status === 409) { await refresh(); navigate('/console'); }
      else if (alive.current) setError(err);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return (
    <div className="col" style={{ gap: 10 }}>
      <p className="auth-or">หรือ</p>
      {location.state?.trialExpired && !error ? (
        <Notice tone="warn">หมดเวลาใช้แบบ guest แล้ว สมัครสมาชิก หรือกดลองใช้ใหม่ได้</Notice>
      ) : null}
      {error ? <Notice tone="warn">{error.message}</Notice> : null}
      <Button icon="play" size="lg" className="auth-cta" loading={busy} onClick={start}>ลองใช้แบบ guest</Button>
      <p className="small muted" style={{ textAlign: 'center' }}>ไม่ต้องสมัคร ใช้ได้ 2 ชั่วโมง ยังรันซิมจริงและบันทึกผลไม่ได้</p>
    </div>
  );
}
