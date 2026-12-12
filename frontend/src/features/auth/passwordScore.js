// แถบความแข็งแรงรหัสผ่าน 4 ขั้น ใช้แนะนำเท่านั้น ไม่บล็อกการส่ง (spec › หน้าเว็บ › สมัคร)
// 0 = ยังไม่กรอก · 1 = สั้นกว่า 8 หรือเดาง่าย · 2 = พอใช้ · 3 = ดี · 4 = แข็งแรง

export const MIN_PASSWORD_LENGTH = 8;

const COMMON = ['password', 'qwerty', '123456', 'abcdef', 'mbot', 'admin', 'letmein', 'iloveyou'];

function variety(value) {
  return [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z\d]/].filter((re) => re.test(value)).length;
}

function isEasy(value) {
  const lower = value.toLowerCase();
  if (/^(.)\1+$/.test(value)) return true;
  if (/^\d+$/.test(value) && value.length < 12) return true;
  return COMMON.some((word) => lower.startsWith(word) && lower.length - word.length < 4);
}

export function passwordScore(value) {
  if (typeof value !== 'string' || value.length === 0) return 0;
  const length = value.length; // นับ UTF-16 เหมือน backend และ validate.js
  if (length < MIN_PASSWORD_LENGTH || isEasy(value)) return 1;
  const kinds = variety(value);
  if ((length >= 12 && kinds >= 3) || (length >= 16 && kinds >= 2)) return 4;
  if (kinds >= 3 || (length >= 12 && kinds >= 2) || length >= 16) return 3;
  return 2;
}

export const SCORE_LABEL = ['', 'อ่อน', 'พอใช้', 'ดี', 'แข็งแรง'];
