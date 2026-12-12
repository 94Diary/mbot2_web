import { MIN_PASSWORD_LENGTH } from './passwordScore.js';

// ตรวจฟอร์มในหน้าเว็บก่อนส่ง · backend ตรวจซ้ำเสมอ (docs/api.md › รหัสผ่าน, สมัครด้วยอีเมล, PATCH /me)
const EMAIL = /^[^\s@]+@[^\s@]+$/;
const CODE = /^[0-9]{6}$/;
// ชื่อที่แสดง (docs/api.md › PATCH /me ข้อ 3–4)
// ข้อ 3: ทุกคำขึ้นต้นด้วยตัวอักษรหรือตัวเลข ตามด้วยตัวอักษร ตัวเลข หรือเครื่องหมายประกอบ (สระ/วรรณยุกต์ไทย) · เว้นวรรคเดียวระหว่างคำ
const NAME_WORDS = /^[\p{L}\p{N}][\p{L}\p{Mn}\p{Mc}\p{N}]*( [\p{L}\p{N}][\p{L}\p{Mn}\p{Mc}\p{N}]*)*$/u;
// ข้อ 4: ตัวที่มองไม่เห็น (variation selector, Hangul filler ฯลฯ) และอักษรที่เป็นอีโมจิ
const NAME_FORBIDDEN = /[\p{Default_Ignorable_Code_Point}\p{Extended_Pictographic}]/u;
const DISPLAY_NAME_ERROR = 'ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว';
export const CODE_LENGTH = 6;
export const DISPLAY_NAME_MAX = 40;

function emailError(email) {
  const value = email.trim();
  if (!value) return 'กรอกอีเมล';
  if (!EMAIL.test(value)) return 'อีเมลไม่ถูกต้อง ตัวอย่าง you@team.local';
  return null;
}

function compact(errors) {
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message));
}

export function validateLogin({ email, password }) {
  return compact({ email: emailError(email), password: password ? null : 'กรอกรหัสผ่าน' });
}

export function validateEmail(email) {
  return compact({ email: emailError(email) });
}

/** เก็บเฉพาะเลข 0-9 ไม่เกิน 6 ตัว · ใช้ทั้งตอนพิมพ์และตอนวางรหัสที่มีช่องว่างหรือขีด */
export function normalizeCode(text) {
  return String(text ?? '').replace(/[^0-9]/g, '').slice(0, CODE_LENGTH);
}

export function validateCode(code) {
  return compact({ code: CODE.test(code) ? null : 'ใส่รหัส 6 หลัก' });
}

/** รหัสผ่าน + ยืนยันรหัสผ่าน · นับความยาวแบบ String.length เหมือน backend */
export function validatePasswordPair({ password, confirm }) {
  let confirmError = null;
  if (!confirm) confirmError = 'กรอกรหัสผ่านอีกครั้ง';
  else if (confirm !== password) confirmError = 'รหัสผ่านทั้งสองช่องไม่ตรงกัน';
  return compact({
    password: password.length >= MIN_PASSWORD_LENGTH ? null : `รหัสผ่านต้องยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัว`,
    confirm: confirmError,
  });
}

/** ข้อ 1: trim แล้วยุบช่องว่างที่ติดกันเป็นช่องเดียว · ค่านี้คือค่าที่ส่งให้ PATCH /me */
export function cleanDisplayName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ');
}

/** จำนวนตัวอักษรของชื่อแบบ code point (หลัง cleanDisplayName) ตรงกับ backend */
export function nameLength(name) {
  return [...cleanDisplayName(name)].length;
}

export function validateDisplayName(name) {
  if (typeof name !== 'string') return { display_name: DISPLAY_NAME_ERROR };
  const clean = cleanDisplayName(name);
  const length = [...clean].length;
  const ok = length >= 1 && length <= DISPLAY_NAME_MAX && NAME_WORDS.test(clean) && !NAME_FORBIDDEN.test(clean);
  return ok ? {} : { display_name: DISPLAY_NAME_ERROR };
}
