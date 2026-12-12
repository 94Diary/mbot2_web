import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { safeNextPath } from '../src/auth/nextPath.js';

// Shared with the frontend: the cases live in one contract file and are not copied here.
const { cases } = JSON.parse(readFileSync(new URL('../../docs/contracts/next-path-cases.json', import.meta.url), 'utf8'));

test('safeNextPath matches every shared contract case', () => {
  assert.ok(cases.length > 0);
  for (const c of cases) {
    assert.equal(safeNextPath(c.next, c.admin), c.expected, JSON.stringify({ next: String(c.next).slice(0, 60), admin: c.admin }));
  }
});
