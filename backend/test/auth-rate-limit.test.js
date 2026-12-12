import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuthRateLimit } from '../src/auth/rateLimit.js';

test('auth limits expire without storing unbounded distinct keys', () => {
  let time = 1000;
  const limit = createAuthRateLimit({ now: () => time, maxEntries: 2 });
  const res = { set() {} };
  limit([['login', 'a', 1, 100]], res);
  assert.throws(() => limit([['login', 'a', 1, 100]], res), { status: 429 });
  limit([['login', 'b', 1, 100]], res);
  assert.throws(() => limit([['login', 'c', 1, 100]], res), { status: 429 });
  time += 101;
  assert.doesNotThrow(() => limit([['login', 'c', 1, 100]], res));
  assert.doesNotThrow(() => limit([['login', 'a', 1, 100]], res));
});
