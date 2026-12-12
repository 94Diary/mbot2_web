import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../lib/auth.jsx';
import { Button, Notice, TextInput } from '../../ui/index.js';
import { DISPLAY_NAME_MAX, cleanDisplayName, nameLength, validateDisplayName } from './validate.js';

/**
 * ฟอร์มชื่อที่แสดง (PATCH /me) ใช้ทั้ง /welcome และ /account
 * กฎชื่อตาม docs/api.md › PATCH /me (ตัวอักษร ตัวเลข เว้นวรรคเดี่ยว 1–40 code point)
 * ไม่ใส่ maxLength เพราะเบราว์เซอร์นับเป็น UTF-16 unit · ใช้ตัวนับแบบ code point + validate แทน
 * ไม่ตัดตัวอักษรที่ผิดกฎทิ้งระหว่างพิมพ์ ให้ผู้ใช้เห็น error แล้วแก้เอง · `before` คือหัวฟอร์ม
 */
export function DisplayNameForm({
  id = 'display-name', initial = '', submitLabel = 'บันทึกชื่อ', onSaved, className = 'col', cta = false, before = null, variant = 'primary',
}) {
  const { saveProfile } = useAuth();
  const [name, setName] = useState(initial);
  const [invalid, setInvalid] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const count = nameLength(name);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const problems = validateDisplayName(name);
    setError(null);
    setInvalid(problems.display_name ?? null);
    if (problems.display_name) {
      document.getElementById(id)?.focus();
      return;
    }
    setBusy(true);
    try {
      const user = await saveProfile({ display_name: cleanDisplayName(name) });
      if (alive.current) onSaved?.(user);
    } catch (err) {
      if (!alive.current) return;
      setError(err);
      if (err.fields?.display_name) document.getElementById(id)?.focus();
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const fieldError = invalid ?? error?.fields?.display_name;
  return (
    <form className={className} onSubmit={submit} aria-busy={busy} noValidate>
      {before}
      {error && !error.fields ? <Notice tone="red">{error.message}</Notice> : null}
      <TextInput id={id} label="ชื่อที่แสดง" autoComplete="nickname" required spellCheck={false}
        value={name} error={fieldError}
        hint={(
          <span className="namehint">
            <span>ใช้ได้เฉพาะตัวอักษรและตัวเลข เว้นวรรคได้</span>
            <span className={`namecount${count > DISPLAY_NAME_MAX ? ' over' : ''}`}>{count}/{DISPLAY_NAME_MAX}</span>
          </span>
        )}
        onChange={(event) => {
          setName(event.target.value);
          if (invalid) setInvalid(null);
          if (error?.fields) setError(null);
        }} />
      <Button type="submit" variant={variant} size={cta ? 'lg' : 'md'} className={cta ? 'auth-cta' : undefined} loading={busy}>
        {busy ? 'บันทึก' : submitLabel}
      </Button>
    </form>
  );
}
