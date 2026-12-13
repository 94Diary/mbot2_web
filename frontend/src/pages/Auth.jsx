import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthShell } from '../features/auth/AuthShell.jsx';
import { GoogleButton } from '../features/auth/GoogleButton.jsx';
import { DisplayNameForm } from '../features/auth/DisplayNameForm.jsx';
import { EmailSignup } from '../features/auth/EmailSignup.jsx';
import { TrialEntry } from '../features/auth/TrialEntry.jsx';
import { MIN_PASSWORD_LENGTH } from '../features/auth/passwordScore.js';
import { validateLogin } from '../features/auth/validate.js';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { authErrorMessage } from '../lib/authErrors.js';
import { fmtDateTime } from '../lib/format.js';
import { googleStartHref, safeNextPath } from '../lib/nextPath.js';
import { useToast } from '../lib/toast.jsx';
import { useSite } from '../lib/useSite.js';
import { Button, Icon, KeyValue, Notice, PasswordInput, Skeleton, TextInput } from '../ui/index.js';

const SUSPEND_REASON = { stop_others: 'สั่งหยุดหุ่นคนอื่นซ้ำๆ', unsafe: 'ใช้หุ่นไม่ปลอดภัย', spam: 'สแปม', terms: 'ผิดข้อตกลง', other: 'อื่นๆ' };
const LOGIN_FIELDS = ['email', 'password'];

function AuthBox({ title, sub, children }) {
  return (
    <main className="authwrap">
      <div className="authbox card pad col fadeup">
        <div><h1>{title}</h1>{sub ? <p className="muted">{sub}</p> : null}</div>
        {children}
      </div>
    </main>
  );
}

function SuspendedNotice({ detail }) {
  return (
    <Notice tone="red" title={detail.message}>
      <div>เหตุผล: {SUSPEND_REASON[detail.reason] ?? 'ไม่ระบุ'}</div>
      <div>{detail.until ? `ใช้ได้อีกครั้ง ${fmtDateTime(detail.until)}` : 'แบนถาวร'}</div>
      {detail.message_to_user ? <div>ข้อความจากผู้ดูแล: “{detail.message_to_user}”</div> : null}
      <div>ติดต่อผู้ดูแลเพื่อขออุทธรณ์</div>
    </Notice>
  );
}

function FormHead({ title, sub }) {
  return (
    <header>
      <h1 className="auth-title">{title}</h1>
      {sub ? <p className="auth-sub">{sub}</p> : null}
    </header>
  );
}

/** ปุ่ม Google + เส้นคั่น · แสดงเฉพาะเมื่อ backend ตั้งค่า Google แล้ว (site.google_login === true) */
function GoogleEntry({ href, label }) {
  const { site } = useSite();
  if (site.google_login !== true) return null;
  return (
    <>
      <GoogleButton href={href} label={label} />
      <p className="auth-or">หรือใช้อีเมล</p>
    </>
  );
}

/** โฟกัสช่องแรกที่ผิด (ใช้ id ของช่อง `${prefix}-${name}`) · เรียกใน event handler เท่านั้น */
function focusFirst(prefix, order, problems) {
  const key = order.find((name) => problems[name]);
  if (key) document.getElementById(`${prefix}-${key}`)?.focus();
}

export function Login({ admin = false }) {
  const { user, login, isAdmin, expired, logout } = useAuth();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { site } = useSite();
  // รหัสจาก ?error= อ่านครั้งเดียวตอนเปิดหน้า แล้วลบออกจาก URL · แสดงผ่านตารางข้อความเท่านั้น ไม่แสดงค่าดิบ
  const [urlError, setUrlError] = useState(() => searchParams.get('error'));
  const [form, setForm] = useState({ email: '', password: '' });
  const [invalid, setInvalid] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [time, setTime] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((retryUntil - time) / 1000));
  const from = safeNextPath(location.state?.from, admin);

  useEffect(() => {
    if (!searchParams.has('error')) return;
    setSearchParams((params) => {
      params.delete('error');
      return params;
    }, { replace: true, state: location.state });
  }, [searchParams, setSearchParams, location.state]);

  useEffect(() => {
    if (!remaining) return undefined;
    const timer = setTimeout(() => setTime(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [remaining, time]);

  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    if (invalid[key]) setInvalid({ ...invalid, [key]: undefined });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy || remaining) return;
    const problems = validateLogin(form);
    setUrlError(null);
    setError(null);
    setInvalid(problems);
    if (Object.keys(problems).length) {
      focusFirst('login', LOGIN_FIELDS, problems);
      return;
    }
    setBusy(true);
    try {
      await login(form.email.trim(), form.password);
    } catch (err) {
      setForm((previous) => ({ ...previous, password: '' }));
      setError(err);
      if (err.code === 'BAD_CREDENTIALS') focusFirst('login', ['password'], { password: true });
      if (err.retryAfter) {
        const now = Date.now();
        setTime(now);
        setRetryUntil(now + err.retryAfter * 1000);
      }
    } finally {
      setBusy(false);
    }
  };

  if (user) {
    if ((!admin && !/^\/admin(?:[/?#]|$)/.test(from)) || isAdmin) return <Navigate to={from} replace />;
    return (
      <AuthShell variant="login">
        <div className="auth-form">
          <FormHead title="บัญชีนี้ไม่มีสิทธิ์เข้าหลังบ้าน" sub="เข้าสู่ระบบด้วยบัญชีผู้ดูแลหรือเจ้าของระบบเพื่อเปิดหน้านี้" />
          {error ? <Notice tone="red">{error.message}</Notice> : null}
          <Button to="/console" variant="primary" size="lg" className="auth-cta">ไปคอนโซลหุ่น</Button>
          <Button loading={busy} onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await logout();
              setForm({ email: '', password: '' });
            } catch (err) {
              setError(err);
            } finally {
              setBusy(false);
            }
          }}>ออกจากระบบเพื่อเปลี่ยนบัญชี</Button>
        </div>
      </AuthShell>
    );
  }

  const fields = { ...(error?.fields ?? {}), ...invalid };
  return (
    <AuthShell variant="login">
      <form className="auth-form fadeup" onSubmit={submit} aria-busy={busy} noValidate>
        <FormHead title={admin ? 'เข้าสู่ระบบผู้ดูแล' : 'เข้าสู่ระบบ'} sub={admin ? 'สำหรับผู้ดูแลและเจ้าของระบบ mBot2' : 'ยินดีต้อนรับกลับ'} />
        {urlError ? (
          <Notice tone={urlError === 'GOOGLE_CANCELLED' ? 'blue' : 'red'}>{authErrorMessage(urlError)}</Notice>
        ) : null}
        {expired && !error && !urlError ? <Notice tone="warn">เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง</Notice> : null}
        {error?.code === 'SUSPENDED' ? <SuspendedNotice detail={error.detail} />
          : error && !error.fields ? <Notice tone="red">{error.message}</Notice> : null}
        {remaining > 0 ? <p className="small muted" role="status">ลองใหม่ได้ใน {remaining} วินาที</p> : null}
        <GoogleEntry href={googleStartHref({ next: from, admin })} label="เข้าสู่ระบบด้วย Google" />
        <TextInput id="login-email" label="อีเมล" type="email" inputMode="email" autoComplete="username"
          maxLength={254} value={form.email} onChange={set('email')} error={fields.email} required />
        <PasswordInput id="login-password" autoComplete="current-password" maxLength={1024}
          value={form.password} onChange={set('password')} error={fields.password} required />
        <Link to="/contact" className="auth-forgot">ลืมรหัสผ่าน?</Link>
        <Button type="submit" variant="primary" size="lg" className="auth-cta" loading={busy} disabled={remaining > 0}>
          {busy ? 'กำลังเข้าสู่ระบบ…' : <>เข้าสู่ระบบ<Icon name="arrow" size={20} /></>}
        </Button>
        {admin ? (
          <p className="auth-foot">ไม่ใช่ผู้ดูแล? <Link to="/login">เข้าสู่ระบบสมาชิก</Link></p>
        ) : (
          <>
            <TrialEntry />
            {site.registration === 'open' ? <p className="auth-foot">ยังไม่มีบัญชี? <Link to="/register">สมัครสมาชิก</Link></p> : null}
            <p className="auth-legal"><Link to="/admin/login">เข้าสู่ระบบผู้ดูแล</Link></p>
          </>
        )}
      </form>
    </AuthShell>
  );
}

export function Register() {
  const { user } = useAuth();
  const { site } = useSite();
  const navigate = useNavigate();
  // ล็อกอินอยู่แล้ว (รวมตอนเพิ่งสมัครเสร็จ) → คอนโซล · ถ้ายังไม่ตั้งชื่อ guard จะพาไป /welcome เอง
  if (user) {
    return <Navigate to={user.needs_display_name === true ? '/welcome' : '/console'} replace state={{ from: '/console' }} />;
  }

  if (site.registration !== 'open') {
    return (
      <AuthShell variant="register">
        <div className="auth-form fadeup">
          <FormHead title="ปิดรับสมัครชั่วคราว" sub="ตอนนี้ยังไม่เปิดรับสมาชิกใหม่ ถ้ามีบัญชีอยู่แล้ว เข้าสู่ระบบได้ตามปกติ" />
          <Button to="/login" variant="primary" size="lg" className="auth-cta">ไปหน้าเข้าสู่ระบบ</Button>
          <p className="auth-foot">มีคำถาม? <Link to="/contact">ติดต่อทีม</Link></p>
        </div>
      </AuthShell>
    );
  }

  const googleHref = googleStartHref({ next: '/console', admin: false });
  const google = site.google_login === true;
  return (
    <AuthShell variant="register">
      <div className="auth-form fadeup">
        <FormHead title="สมัครสมาชิก" />
        {site.email_signup === true ? (
          <EmailSignup
            intro={<GoogleEntry href={googleHref} label="สมัครด้วย Google" />}
            onDone={() => navigate('/welcome', { replace: true, state: { from: '/console' } })} />
        ) : (
          <>
            <Notice tone="blue" title="ตอนนี้สมัครด้วยอีเมลไม่ได้">
              เพราะเว็บยังไม่ได้ตั้งค่าการส่งอีเมล {google ? 'สมัครด้วย Google แทน' : 'ติดต่อผู้ดูแลเพื่อขอบัญชี'}
            </Notice>
            {google ? <GoogleButton href={googleHref} label="สมัครด้วย Google" />
              : <Button to="/contact" variant="primary" size="lg" className="auth-cta">ติดต่อผู้ดูแล</Button>}
          </>
        )}
        <TrialEntry />
        <p className="auth-legal">
          การสมัครถือว่ายอมรับ <Link to="/terms">ข้อตกลงการใช้งาน</Link> และ <Link to="/privacy">นโยบายความเป็นส่วนตัว</Link>
        </p>
        <p className="auth-foot">มีบัญชีแล้ว? <Link to="/login">เข้าสู่ระบบ</Link></p>
      </div>
    </AuthShell>
  );
}

/** ตั้งชื่อที่แสดงครั้งแรก · RequirePerm พามาที่นี่พร้อม state.from เมื่อ user.needs_display_name === true */
export function Welcome() {
  const { user, loading, logout } = useAuth();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const next = safeNextPath(location.state?.from, false);

  if (loading) return <div className="wrap page"><Skeleton height={32} width="40%" /><Skeleton height={240} /></div>;
  if (!user) return <Navigate to="/login" replace state={location.state} />;
  if (user.needs_display_name !== true) return <Navigate to={next} replace />;

  const signOut = async () => {
    try {
      await logout();
    } catch (err) {
      toast(err.message, 'err');
    }
  };

  return (
    <AuthShell variant="welcome">
      <div className="auth-form fadeup">
        <DisplayNameForm id="welcome-name" className="signup-form" cta initial={user.display_name ?? ''}
          submitLabel="บันทึกและเริ่มใช้งาน"
          before={<FormHead title="ตั้งชื่อที่แสดง" sub="ชื่อนี้จะแสดงในคอนโซลและประวัติภารกิจ เปลี่ยนได้ภายหลังที่หน้าบัญชี" />}
          onSaved={() => navigate(next, { replace: true })} />
        <p className="auth-foot">
          เข้าสู่ระบบเป็น <span className="signup-email">{user.email}</span>
          <br /><button type="button" className="link" onClick={signOut}>ไม่ใช่บัญชีของคุณ? ออกจากระบบ</button>
        </p>
      </div>
    </AuthShell>
  );
}

function PasswordSection() {
  const toast = useToast();
  const [form, setForm] = useState({ current: '', next: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/me/password', { method: 'POST', body: form });
      setForm({ current: '', next: '' });
      toast('เปลี่ยนรหัสผ่านแล้ว · ออกจากระบบเครื่องอื่นให้แล้ว');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="col" onSubmit={submit} noValidate>
      <p className="small muted">เปลี่ยนแล้วเครื่องอื่นที่เข้าสู่ระบบไว้จะถูกออกจากระบบ</p>
      {error && !error.fields ? <Notice tone="red">{error.message}</Notice> : null}
      <PasswordInput label="รหัสผ่านปัจจุบัน" autoComplete="current-password" value={form.current}
        onChange={(e) => setForm({ ...form, current: e.target.value })} error={error?.fields?.current} />
      <PasswordInput label="รหัสผ่านใหม่" autoComplete="new-password" value={form.next} hint={`อย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร`}
        onChange={(e) => setForm({ ...form, next: e.target.value })} error={error?.fields?.next} />
      <Button type="submit" variant="primary" loading={busy}>เปลี่ยนรหัสผ่าน</Button>
    </form>
  );
}

export function Account() {
  const { user } = useAuth();
  const toast = useToast();
  if (!user) return null; // RequirePerm กันไว้แล้ว

  return (
    <AuthBox title="บัญชีของฉัน" sub="แก้ชื่อที่แสดงและรหัสผ่านของคุณ">
      <section className="acct-section" aria-labelledby="acct-profile">
        <h2 id="acct-profile" className="acct-h">ข้อมูลบัญชี</h2>
        <KeyValue label="อีเมล">{user.email}</KeyValue>
        <DisplayNameForm initial={user.display_name ?? ''} submitLabel="บันทึกชื่อ" variant="default" onSaved={() => toast('บันทึกชื่อแล้ว')} />
      </section>
      <section className="acct-section" aria-labelledby="acct-password">
        <h2 id="acct-password" className="acct-h">รหัสผ่าน</h2>
        {user.has_password === false
          ? <Notice tone="blue">บัญชีนี้เข้าสู่ระบบด้วย Google จึงไม่มีรหัสผ่านให้เปลี่ยน</Notice>
          : <PasswordSection />}
      </section>
    </AuthBox>
  );
}

export function NotFound() {
  return (
    <AuthBox title="ไม่พบหน้านี้" sub="ลิงก์อาจผิดหรือหน้าถูกย้ายไปแล้ว">
      <Button variant="primary" to="/console">ไปคอนโซล</Button>
    </AuthBox>
  );
}
