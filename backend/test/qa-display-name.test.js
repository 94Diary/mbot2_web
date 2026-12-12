// QA: display name rules (docs/api.md › PATCH /me steps 1–4, toDisplayName, emailLocalPart).
// Imports the frontend validator too, so a drift between the two sides fails here.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { emailLocalPart, toDisplayName, validateDisplayName } from '../src/auth/users.js';
import { googleDisplayName } from '../src/auth/googleAccounts.js';
import {
  cleanDisplayName, nameLength, validateDisplayName as uiValidate,
} from '../../frontend/src/features/auth/validate.js';
import { loggedIn, makeUser, startTestApp } from './helpers.js';

const uiOk = (v) => Object.keys(uiValidate(v)).length === 0;
const apiOk = (v) => validateDisplayName(v) !== null;

const THAI_OK = ['น้ำค้าง', 'กิ่งก้าน', 'ฤๅษี', 'ฦๅ', '๑๒๓', 'สมชาย ใจดี', 'เด็กๆ', 'ไก่', 'ปั๊ม', 'ศรีฯ'.slice(0, 3), 'ผู้ใหญ่บ้าน 2'];
const EMOJI = [
  '😀', 'นก😀', '❤️', '❤', '👍🏽', 'a👍🏽', '👨‍👩‍👧', 'a‍b', '1️⃣', '1⃣', '#️⃣',
  '🇹🇭', 'a🇹🇭', '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}', 'a\u{E0067}', 'ก️', 'ก︎',
  'a\u{E0100}', '©', '™', '★', '🄰', 'a​', 'a⁠b', '­',
];
const SPACES = [' ', '\t', '\n', '\r\n', '　', ' ', ' ', '﻿', ' ', '\v', '\f'];
const TRICKY = [
  ...THAI_OK, ...EMOJI, '', ' ', 'a', 'A'.repeat(40), 'A'.repeat(41), 'ก'.repeat(40), 'ก'.repeat(41),
  'น้ำ'.repeat(14), '𠀀'.repeat(40), '𠀀'.repeat(41), 'a_b', 'nok.s_99', 'O\'Brien', 'José', 'Zoë', 'Ωμέγα', '李小龍', '김민수',
  'Иван', 'محمد', '́a', 'á', 'x' + '́'.repeat(39), '<script>', 'a  b', '  a b  ',
  ...SPACES.flatMap((s) => [`a${s}b`, `${s}a${s}`, `a${s}${s}b`, s]),
];

test('frontend and backend validateDisplayName agree on every tricky input', () => {
  for (const v of TRICKY) {
    assert.equal(uiOk(v), apiOk(v), `drift on ${JSON.stringify(v)}`);
    if (apiOk(v)) {
      assert.equal(cleanDisplayName(v), validateDisplayName(v), `clean value drift on ${JSON.stringify(v)}`);
      assert.equal(nameLength(v), [...validateDisplayName(v)].length);
    }
  }
  for (const v of [null, undefined, 123, {}, []]) assert.equal(uiOk(v), apiOk(v), `drift on ${String(v)}`);
});

test('the value the UI sends is accepted unchanged by the server', () => {
  for (const v of TRICKY) {
    if (!uiOk(v)) continue;
    const sent = cleanDisplayName(v);
    assert.equal(validateDisplayName(sent), sent, JSON.stringify(v));
  }
});

test('Thai names, tone marks and Thai digits pass', () => {
  for (const v of THAI_OK) assert.ok(apiOk(v) && uiOk(v), v);
});

test('no emoji, ZWJ, skin tone, keycap, flag, tag or variation selector gets through', () => {
  for (const v of EMOJI) {
    assert.equal(apiOk(v), false, JSON.stringify(v));
    assert.equal(uiOk(v), false, JSON.stringify(v));
  }
});

test('\\s variants are collapsed to one ASCII space on both sides', () => {
  for (const s of SPACES) {
    assert.equal(validateDisplayName(`a${s}${s}b`), 'a b', JSON.stringify(s));
    assert.equal(cleanDisplayName(`a${s}${s}b`), 'a b', JSON.stringify(s));
    assert.equal(validateDisplayName(`${s}a${s}`), 'a', JSON.stringify(s));
  }
});

test('toDisplayName and emailLocalPart always return a valid name (or "")', () => {
  for (const v of TRICKY) {
    const out = toDisplayName(v);
    assert.ok(out === '' || validateDisplayName(out) === out, `toDisplayName(${JSON.stringify(v)}) = ${JSON.stringify(out)}`);
    assert.ok(out === '' || uiOk(out));
    const local = emailLocalPart(`${v}@x.com`);
    assert.equal(validateDisplayName(local), local, `emailLocalPart(${JSON.stringify(v)}) = ${JSON.stringify(local)}`);
  }
  // Cutting at 40 must not leave a trailing space or a split surrogate pair.
  for (const pad of [39, 40, 41]) {
    for (const tail of [' x', '😀x', '𠀀', ' 𠀀𠀀']) {
      const out = toDisplayName('a'.repeat(pad) + tail);
      assert.equal(validateDisplayName(out), out, JSON.stringify(out));
      assert.ok([...out].length <= 40);
    }
  }
  assert.equal(toDisplayName('a'.repeat(39) + ' b'), 'a'.repeat(39));
  assert.equal(emailLocalPart('nok.s_99@x.com'), 'nok s 99');
  assert.equal(emailLocalPart('😀.___@x.com'), 'สมาชิก');
  assert.equal(emailLocalPart('@x.com'), 'สมาชิก');
  assert.equal(googleDisplayName({ name: '😀👍🏽', email: 'nok@x.com' }), 'nok');
  assert.equal(googleDisplayName({ name: 'Nok 🇹🇭 Smith', email: 'nok@x.com' }), 'Nok Smith');
});

// ---- Findings (red until fixed) ----

test('BUG (น่าสงสัย/medium): an invisible name made only of Hangul filler is accepted', () => {
  // U+3164 HANGUL FILLER and U+FFA0 HALFWIDTH HANGUL FILLER are category Lo but render as blank.
  // U+115F/U+1160 are Lo fillers too. A blank display name lets a user look nameless or copy someone.
  // Same class: invisible Mn (U+034F, U+180B, U+17B4) make "a᠋b" look exactly like "ab".
  // All 11 code points that pass today are \p{Default_Ignorable_Code_Point}; no Thai letter is.
  for (const v of ['ㅤ', 'ﾠ', 'ᅟ', 'aㅤㅤㅤb', 'a᠋b', 'a͏b', 'a឴b']) {
    assert.equal(apiOk(v), false, `server accepted ${JSON.stringify(v)}`);
  }
});

test('BUG (low/น่าสงสัย): U+2139 INFORMATION SOURCE is Ll but also an emoji', () => {
  // The only Extended_Pictographic code point inside \p{L}; some fonts draw it as the blue emoji.
  assert.equal(apiOk('aℹ'), false);
});

test('BUG (low): a name made only of combining marks is accepted', () => {
  // A lone Thai tone mark or Zalgo stack has no base letter; the rule says letters and digits.
  for (const v of ['่', '้้้', '́'.repeat(40)]) {
    assert.equal(apiOk(v), false, `server accepted ${JSON.stringify(v)}`);
  }
});

// ---- PATCH /me stores the collapsed value ----
let t;
before(async () => { t = await startTestApp(); });
after(() => t.close());

test('PATCH /me stores the trimmed, collapsed value for NBSP, tab, U+3000', async () => {
  const user = await makeUser(t.db, 'qa-collapse');
  const c = await loggedIn(t.base, user);
  const res = await c.patch('/api/v1/me', { display_name: '　สมชาย \t　ใจดี\n' });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.display_name, 'สมชาย ใจดี');
  assert.equal(t.db.prepare('SELECT display_name FROM users WHERE id = ?').get(user.id).display_name, 'สมชาย ใจดี');
  const forty = 'น้ำ'.repeat(13) + 'ก'; // 40 code points, 14 visible clusters
  assert.equal((await c.patch('/api/v1/me', { display_name: forty })).status, 200);
  assert.equal((await c.patch('/api/v1/me', { display_name: forty + 'ก' })).status, 400);
});
