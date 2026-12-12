import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { Button, Icon, Notice, PasswordInput, TextInput } from '../../ui/index.js';
import { CodeInput } from './CodeInput.jsx';
import { PasswordStrength } from './PasswordStrength.jsx';
import { useCountdown } from './useCountdown.js';
import { validateCode, validateEmail, validatePasswordPair } from './validate.js';

const STEPS = {
  email: { n: 1, label: 'กรอกอีเมล', first: 'signup-email' },
  code: { n: 2, label: 'ใส่รหัสยืนยัน', first: 'signup-code' },
  password: { n: 3, label: 'ตั้งรหัสผ่าน', first: 'signup-password' },
};
const PASSWORD_FIELDS = ['password', 'confirm'];
// ค่าตาม contract เผื่อคำตอบไม่มีตัวเลข (เช่นได้ RESEND_TOO_SOON ตั้งแต่ขั้น ก)
const CODE_TTL_S = 600;
const RESEND_AFTER_S = 60;
// error ที่ทำให้รหัสเดิมใช้ต่อไม่ได้ ต้องขอรหัสใหม่
const CODE_DEAD = new Set(['CODE_EXPIRED', 'CODE_ATTEMPTS_EXCEEDED']);

function focusField(id, select = false) {
  const input = document.getElementById(id);
  input?.focus();
  if (select) input?.select();
}

function retrySeconds(err) {
  return err.retryAfter ?? err.detail?.retry_after_s;
}

/** แถบขั้น 3 ช่อง · ข้อความ "ขั้นที่ N จาก 3" คือตัวบอกจริง (live region) แถบเป็นภาพประกอบ */
function StepMeter({ step }) {
  const { n, label } = STEPS[step];
  return (
    <div className="signup-meter">
      <ol className="signup-track" aria-hidden="true">
        {[1, 2, 3].map((i) => <li key={i} className={i < n ? 'done' : i === n ? 'now' : undefined} />)}
      </ol>
      <p className="signup-step" aria-live="polite">ขั้นที่ {n} จาก 3 · {label}</p>
    </div>
  );
}

/**
 * สมัครด้วยอีเมล 3 ขั้นในหน้าเดียว (docs/api.md › สมัครด้วยอีเมล, spec › สถานะของหน้าจอ › /register)
 * ก อีเมล → send-code · ข รหัส 6 หลัก → verify-code · ค รหัสผ่าน → completeSignup → onDone(user)
 * signup_token อยู่ใน state ของ component นี้เท่านั้น ไม่ลง URL, localStorage หรือ sessionStorage
 * รีเฟรชหรือออกจากหน้า = เริ่มขั้น ก ใหม่ (ตั้งใจ)
 * `intro` (ปุ่ม Google) แสดงเฉพาะขั้น ก
 */
export function EmailSignup({ onDone, intro = null }) {
  const { completeSignup } = useAuth();
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(null); // { email (ตัวเล็กจาก server), minutes }
  const [code, setCode] = useState('');
  const [token, setToken] = useState(null);
  const [pw, setPw] = useState({ password: '', confirm: '' });
  const [invalid, setInvalid] = useState({});
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(null); // 'send' | 'resend' | 'verify' | 'complete'
  const [codeDead, setCodeDead] = useState(false);
  const [cooldown, startCooldown] = useCountdown();
  const [retry, startRetry] = useCountdown();

  const alive = useRef(true);
  const moved = useRef(false);
  const inFlight = useRef(false); // กันกดซ้ำก่อน re-render จะปิดปุ่มทัน
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  // เปลี่ยนขั้นแล้วโฟกัสช่องแรกของขั้นนั้น (ไม่ขโมยโฟกัสตอนเปิดหน้า)
  useEffect(() => {
    if (moved.current) focusField(STEPS[step].first);
  }, [step]);

  const goTo = (next) => {
    moved.current = true;
    setInvalid({});
    setStep(next);
  };

  /** ห่อทุกคำขอ: กันกดซ้ำ ล้างข้อความเดิม และไม่ setState หลัง unmount */
  const run = async (kind, task) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setError(null);
    setInfo(null);
    try {
      await task();
    } catch (err) {
      if (!alive.current) return;
      setError(err);
      if (err.code === 'RATE_LIMITED' && err.retryAfter) startRetry(err.retryAfter);
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const sendCode = async (address, resend) => {
    try {
      const res = await api('/auth/signup/send-code', { method: 'POST', body: { email: address } });
      if (!alive.current) return;
      setSent({ email: res.email, minutes: Math.round((res.expires_in_s ?? CODE_TTL_S) / 60) });
      setCode('');
      setCodeDead(false);
      setInvalid({});
      startCooldown(res.resend_after_s ?? RESEND_AFTER_S);
      if (resend) {
        setInfo('ส่งรหัสใหม่แล้ว ใช้รหัสจากอีเมลฉบับล่าสุด');
        focusField(STEPS.code.first);
      } else {
        goTo('code');
      }
    } catch (err) {
      if (err.code !== 'RESEND_TOO_SOON' || !alive.current) throw err;
      // เพิ่งส่งรหัสไปที่อีเมลนี้ (เช่นรีเฟรชหน้ากลางทาง) → ใช้รหัสเดิมได้เลย ไม่ต้องรอ
      startCooldown(retrySeconds(err) ?? RESEND_AFTER_S);
      if (resend) return;
      setSent({ email: address.toLowerCase(), minutes: CODE_TTL_S / 60 });
      setCode('');
      setInfo('ส่งรหัสไปที่อีเมลนี้แล้วเมื่อครู่ ใช้รหัสจากอีเมลนั้นได้เลย');
      goTo('code');
    }
  };

  const submitEmail = (event) => {
    event.preventDefault();
    if (busy || retry) return;
    const problems = validateEmail(email);
    setInvalid(problems);
    if (problems.email) {
      setError(null);
      focusField(STEPS.email.first);
      return;
    }
    run('send', () => sendCode(email.trim(), false));
  };

  const resend = () => {
    if (busy || cooldown || !sent) return;
    run('resend', () => sendCode(sent.email, true));
  };

  const submitCode = (event) => {
    event.preventDefault();
    if (busy || retry || codeDead) return;
    const problems = validateCode(code);
    setInvalid(problems);
    if (problems.code) {
      setError(null);
      focusField(STEPS.code.first);
      return;
    }
    run('verify', async () => {
      try {
        const res = await api('/auth/signup/verify-code', { method: 'POST', body: { email: sent.email, code } });
        if (!alive.current) return;
        setToken(res.signup_token);
        setCode('');
        goTo('password');
      } catch (err) {
        if (CODE_DEAD.has(err.code)) setCodeDead(true);
        if (err.code === 'INVALID_CODE' || err.fields?.code) focusField(STEPS.code.first, true);
        throw err;
      }
    });
  };

  const submitPassword = (event) => {
    event.preventDefault();
    if (busy || retry || !token) return;
    const problems = validatePasswordPair(pw);
    setInvalid(problems);
    const first = PASSWORD_FIELDS.find((name) => problems[name]);
    if (first) {
      setError(null);
      focusField(`signup-${first}`);
      return;
    }
    run('complete', async () => {
      try {
        const user = await completeSignup({ signup_token: token, password: pw.password });
        if (alive.current) onDone?.(user);
      } catch (err) {
        if (err.code === 'SIGNUP_TOKEN_INVALID' || err.code === 'EMAIL_TAKEN') setToken(null);
        if (err.code === 'SIGNUP_TOKEN_INVALID') {
          // token หมดอายุหรือถูกใช้แล้ว: เริ่มใหม่ที่ขั้น ก พร้อมอีเมลเดิม
          setPw({ password: '', confirm: '' });
          setSent(null);
          goTo('email');
        }
        throw err;
      }
    });
  };

  const changeEmail = () => {
    if (busy) return;
    setError(null);
    setInfo(null);
    setCode('');
    goTo('email');
  };

  const clearField = (...names) => {
    if (names.some((name) => invalid[name])) {
      setInvalid((previous) => ({ ...previous, ...Object.fromEntries(names.map((name) => [name, undefined])) }));
    }
    if (error?.fields && names.some((name) => error.fields[name])) setError(null);
  };

  const fields = { ...(error?.fields ?? {}), ...invalid };
  const noticeError = error && !error.fields ? error : null;

  return (
    <div className="signup">
      {step === 'email' ? intro : null}
      <StepMeter step={step} />
      {info ? <Notice tone="go">{info}</Notice> : null}
      {noticeError ? (
        <Notice tone="red">
          {noticeError.message}
          {noticeError.code === 'EMAIL_TAKEN' ? <> <Link to="/login">ไปหน้าเข้าสู่ระบบ</Link></> : null}
        </Notice>
      ) : null}
      {retry > 0 ? <p className="small muted" role="status">ลองใหม่ได้ใน {retry} วินาที</p> : null}

      {step === 'email' ? (
        <form className="signup-form fadeup" onSubmit={submitEmail} aria-busy={Boolean(busy)} noValidate>
          <TextInput id="signup-email" label="อีเมล" type="email" inputMode="email" autoComplete="email" maxLength={254}
            value={email} error={fields.email} required
            onChange={(event) => { setEmail(event.target.value); clearField('email'); }} />
          <Button type="submit" variant="primary" size="lg" className="auth-cta" loading={busy === 'send'} disabled={retry > 0}>
            {busy === 'send' ? 'ส่งรหัส' : <>ส่งรหัสยืนยัน<Icon name="arrow" size={20} /></>}
          </Button>
        </form>
      ) : null}

      {step === 'code' && sent ? (
        <form className="signup-form fadeup" onSubmit={submitCode} aria-busy={Boolean(busy)} noValidate>
          <p className="signup-sent">
            <Icon name="mail" size={18} />
            <span>ส่งรหัส 6 หลักไปที่ <strong className="signup-email">{sent.email}</strong> แล้ว รหัสใช้ได้ {sent.minutes} นาที</span>
          </p>
          <CodeInput id="signup-code" value={code} error={fields.code}
            onChange={(next) => { setCode(next); clearField('code'); }} />
          <Button type="submit" variant="primary" size="lg" className="auth-cta" loading={busy === 'verify'}
            disabled={retry > 0 || codeDead}>
            {busy === 'verify' ? 'ตรวจรหัส' : 'ยืนยันรหัส'}
          </Button>
          <div className="signup-resend">
            <Button icon="refresh" onClick={resend} loading={busy === 'resend'} disabled={cooldown > 0}
              variant={codeDead && !cooldown ? 'primary' : 'default'} aria-describedby="signup-resend-note">
              ส่งรหัสอีกครั้ง
            </Button>
            <span id="signup-resend-note" className="signup-note">
              {cooldown > 0 ? `ส่งอีกครั้งได้ใน ${cooldown} วินาที` : 'ไม่เห็นอีเมล? ดูในโฟลเดอร์สแปมด้วย'}
            </span>
          </div>
          <button type="button" className="link signup-change" onClick={changeEmail}>เปลี่ยนอีเมล</button>
        </form>
      ) : null}

      {step === 'password' ? (
        <form className="signup-form fadeup" onSubmit={submitPassword} aria-busy={Boolean(busy)} noValidate>
          <p className="signup-verified">
            <Icon name="check" size={18} />
            <span>ยืนยันอีเมลแล้ว <strong className="signup-email">{sent?.email}</strong></span>
          </p>
          {/* ให้ตัวจัดการรหัสผ่านรู้ว่ารหัสนี้เป็นของอีเมลไหน */}
          <input type="email" name="username" autoComplete="username" value={sent?.email ?? ''} readOnly hidden />
          <PasswordInput id="signup-password" autoComplete="new-password" maxLength={1024} required
            value={pw.password} error={fields.password} hint={<PasswordStrength value={pw.password} />}
            onChange={(event) => { setPw({ ...pw, password: event.target.value }); clearField('password', 'confirm'); }} />
          <PasswordInput id="signup-confirm" label="ยืนยันรหัสผ่าน" autoComplete="new-password" maxLength={1024} required
            value={pw.confirm} error={fields.confirm}
            onChange={(event) => { setPw({ ...pw, confirm: event.target.value }); clearField('confirm'); }} />
          <Button type="submit" variant="primary" size="lg" className="auth-cta" loading={busy === 'complete'}
            disabled={retry > 0 || !token}>
            สร้างบัญชี
          </Button>
        </form>
      ) : null}
    </div>
  );
}
