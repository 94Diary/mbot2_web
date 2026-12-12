import { TextInput } from '../../ui/index.js';
import { normalizeCode } from './validate.js';

/**
 * ช่องรหัสยืนยัน 6 หลักจากอีเมล · รับเฉพาะเลข 0-9 (วางรหัสที่มีช่องว่างหรือขีดได้)
 * ไม่ใส่ maxLength เพราะเบราว์เซอร์จะตัดข้อความที่วางก่อนเราลบช่องว่าง · normalizeCode ตัดที่ 6 หลักแทน
 */
export function CodeInput({ id, value, onChange, error, disabled }) {
  return (
    <TextInput id={id} label="รหัสยืนยัน 6 หลัก" className="code-in" value={value} error={error} disabled={disabled}
      inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" spellCheck={false} required
      onChange={(event) => onChange(normalizeCode(event.target.value))} />
  );
}
