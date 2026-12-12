import { describe, expect, it } from 'vitest';
import {
  cleanDisplayName, nameLength, normalizeCode, validateCode, validateDisplayName, validateEmail, validateLogin, validatePasswordPair,
} from './validate.js';

describe('validateLogin', () => {
  it('passes a filled form', () => {
    expect(validateLogin({ email: ' nok@example.com ', password: 'x' })).toEqual({});
  });

  it('asks for missing or malformed fields', () => {
    expect(validateLogin({ email: '', password: '' })).toEqual({ email: 'กรอกอีเมล', password: 'กรอกรหัสผ่าน' });
    expect(validateLogin({ email: 'nok@', password: 'x' }).email).toMatch(/^อีเมลไม่ถูกต้อง/);
  });
});

describe('validateEmail', () => {
  it('passes a trimmed address and rejects broken ones', () => {
    expect(validateEmail(' Nok@Example.com ')).toEqual({});
    expect(validateEmail('')).toEqual({ email: 'กรอกอีเมล' });
    expect(validateEmail('ford@').email).toMatch(/^อีเมลไม่ถูกต้อง/);
  });
});

describe('normalizeCode / validateCode', () => {
  it('keeps only 0-9 and at most 6 digits', () => {
    expect(normalizeCode(' 04-82 13x9')).toBe('048213');
    expect(normalizeCode('๐๑๒')).toBe(''); // เลขไทยไม่ใช่รหัสที่ backend รับ
    expect(normalizeCode(undefined)).toBe('');
  });

  it('wants exactly 6 digits', () => {
    expect(validateCode('12345')).toEqual({ code: 'ใส่รหัส 6 หลัก' });
    expect(validateCode('048213')).toEqual({});
  });
});

describe('validatePasswordPair', () => {
  const ok = { password: 'maze-runner-8', confirm: 'maze-runner-8' };

  it('passes a matching pair', () => {
    expect(validatePasswordPair(ok)).toEqual({});
  });

  it('blocks mismatched passwords', () => {
    expect(validatePasswordPair({ password: 'abcdefgh', confirm: 'abcdefgx' }).confirm).toBe('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
  });

  it('requires at least 8 characters and the confirmation', () => {
    expect(validatePasswordPair({ password: 'short12', confirm: '' }))
      .toEqual({ password: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว', confirm: 'กรอกรหัสผ่านอีกครั้ง' });
  });

  it('counts UTF-16 units like the backend (String.length)', () => {
    const fourEmoji = '\u{1F916}\u{1F916}\u{1F916}\u{1F916}'; // 4 code points = 8 UTF-16 units
    expect(validatePasswordPair({ password: fourEmoji, confirm: fourEmoji })).toEqual({});
    const sevenUnits = '\u{1F916}\u{1F916}\u{1F916}a';
    expect(validatePasswordPair({ password: sevenUnits, confirm: sevenUnits }))
      .toEqual({ password: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว' });
  });
});

describe('validateDisplayName (docs/api.md › PATCH /me ข้อ 1–4)', () => {
  const ERROR = { display_name: 'ชื่อใช้ได้เฉพาะตัวอักษรและตัวเลข ยาว 1–40 ตัว' };

  it('allows letters, digits and Thai with vowels and tone marks', () => {
    expect(validateDisplayName('นก')).toEqual({});
    expect(validateDisplayName('สมชาย ใจดี')).toEqual({});
    expect(validateDisplayName('น้ำผึ้ง')).toEqual({}); // ้ ํ ึ ้ เป็น Mn
    expect(validateDisplayName('กิ่งก้าน ๒๕๖๙')).toEqual({});
    expect(validateDisplayName('Ford 42')).toEqual({});
    expect(validateDisplayName('Zoë Ñoño')).toEqual({});
  });

  it('trims and collapses spaces before checking the length', () => {
    expect(validateDisplayName('  นก   น้อย  ')).toEqual({});
    expect(validateDisplayName('ก'.repeat(40))).toEqual({});
    expect(validateDisplayName(` ${'ก'.repeat(20)}     ${'ข'.repeat(19)} `)).toEqual({}); // 40 หลังยุบ
    expect(validateDisplayName('ก'.repeat(41))).toEqual(ERROR);
    expect(validateDisplayName('   ')).toEqual(ERROR);
    expect(validateDisplayName('')).toEqual(ERROR);
  });

  it.each([
    ['emoji', 'นก😀'],
    ['emoji only', '😀'],
    ['keycap', '1\uFE0F\u20E3'],
    ['keycap without selector', '1\u20E3'],
    ['flag', '\u{1F1F9}\u{1F1ED}'],
    ['underscore', 'nok_noi'],
    ['variation selector', 'a\uFE0F'],
    ['ideographic variation selector', 'a\u{E0100}'],
    ['punctuation', 'nok.noi'],
    ['control character', 'a\u0007'],
    ['zero-width joiner', 'a\u200Db'],
  ])('rejects %s', (_label, name) => {
    expect(validateDisplayName(name)).toEqual(ERROR);
  });

  it.each([
    ['สมชาย ใจดี'], ['น้ำค้าง'], ['ฤๅษี'], ['เด็กๆ'], ['ไก่ แม่ โอ่ง ใบ'],
  ])('allows Thai word %s (QA ข้อ 3)', (name) => {
    expect(validateDisplayName(name)).toEqual({});
  });

  it.each([
    ['a lone tone mark', '\u0E48'],
    ['a word starting with a tone mark', 'นก \u0E48ก'],
    ['40 combining acute accents (Zalgo)', '\u0301'.repeat(40)],
    ['the Hangul filler', '\u3164'],
    ['Hangul filler between letters', 'a\u3164b'],
    ['a Mongolian variation selector', 'a\u180Bb'],
    ['combining grapheme joiner', 'a\u034Fb'],
    ['an emoji letter (information source)', 'a\u2139'],
  ])('rejects %s (QA ข้อ 3–4)', (_label, name) => {
    expect(validateDisplayName(name)).toEqual(ERROR);
  });

  it('follows the contract for marks after a letter (contract allows them, see report)', () => {
    // docs/api.md ข้อ 3 รับเครื่องหมายประกอบกี่ตัวก็ได้หลังตัวอักษร ฝั่งหน้าเว็บต้องตรงกับ backend จึงยังรับ
    expect(validateDisplayName(`a${'\u0301'.repeat(20)}`)).toEqual({});
  });

  it('rejects non-strings', () => {
    expect(validateDisplayName(null)).toEqual(ERROR);
    expect(validateDisplayName(42)).toEqual(ERROR);
  });
});

describe('cleanDisplayName / nameLength', () => {
  it('trims, collapses whitespace and counts code points', () => {
    expect(cleanDisplayName('  นก \t  น้อย ')).toBe('นก น้อย');
    expect(nameLength('  a   b ')).toBe(3);
    expect(nameLength('\u{1F1F9}\u{1F1ED}')).toBe(2);
  });
});
