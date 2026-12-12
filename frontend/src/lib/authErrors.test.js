import { describe, expect, it } from 'vitest';
import { AUTH_ERROR_MESSAGES, authErrorMessage } from './authErrors.js';

const FAILED = 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง';

describe('authErrorMessage', () => {
  it('maps contract codes to Thai messages', () => {
    expect(authErrorMessage('SUSPENDED')).toBe('บัญชีนี้ถูกระงับหรือแบน ติดต่อผู้ดูแล');
    expect(authErrorMessage('GOOGLE_CANCELLED')).toBe('ยกเลิกการเข้าสู่ระบบด้วย Google แล้ว');
  });

  it('has a message for all 9 codes in the contract', () => {
    const codes = ['GOOGLE_CANCELLED', 'GOOGLE_FAILED', 'GOOGLE_EMAIL_UNVERIFIED', 'GOOGLE_ACCOUNT_MISMATCH',
      'ACCOUNT_DELETED', 'REGISTRATION_CLOSED', 'SUSPENDED', 'GOOGLE_NOT_CONFIGURED', 'RATE_LIMITED'];
    expect(Object.keys(AUTH_ERROR_MESSAGES).sort()).toEqual([...codes].sort());
    for (const code of codes) expect(authErrorMessage(code)).toMatch(/\S/);
  });

  it('is frozen', () => {
    expect(Object.isFrozen(AUTH_ERROR_MESSAGES)).toBe(true);
  });

  it.each(['__proto__', 'toString', 'constructor', '<script>', 'suspended', '', null, undefined, 42, {}])(
    'falls back to GOOGLE_FAILED for %s', (code) => {
      expect(authErrorMessage(code)).toBe(FAILED);
    },
  );
});
