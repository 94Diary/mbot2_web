// ข้อความของ ?error=<CODE> ที่ backend ส่งกลับมาหลัง flow ของ Google (docs/api.md › รหัสใน ?error=)
// ห้ามแสดงค่าจาก URL ตรงๆ: รหัสที่ไม่รู้จักใช้ข้อความของ GOOGLE_FAILED

export const AUTH_ERROR_MESSAGES = Object.freeze({
  GOOGLE_CANCELLED: 'ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว',
  GOOGLE_FAILED: 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง',
  GOOGLE_EMAIL_UNVERIFIED: 'อีเมลของบัญชี Google นี้ยังไม่ได้ยืนยัน ยืนยันอีเมลกับ Google ก่อนแล้วลองใหม่',
  GOOGLE_ACCOUNT_MISMATCH: 'อีเมลนี้ผูกกับบัญชี Google อื่นแล้ว',
  ACCOUNT_DELETED: 'บัญชีนี้ถูกลบแล้ว ติดต่อผู้ดูแล',
  REGISTRATION_CLOSED: 'ตอนนี้ปิดรับสมัครสมาชิก บัญชี Google นี้ยังไม่มีบัญชีในเว็บ',
  SUSPENDED: 'บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล',
  GOOGLE_NOT_CONFIGURED: 'เว็บนี้ยังไม่ได้ตั้งค่าการเข้าสู่ระบบด้วย Google',
  RATE_LIMITED: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
});

export function authErrorMessage(code) {
  if (typeof code === 'string' && Object.hasOwn(AUTH_ERROR_MESSAGES, code)) return AUTH_ERROR_MESSAGES[code];
  return AUTH_ERROR_MESSAGES.GOOGLE_FAILED;
}
