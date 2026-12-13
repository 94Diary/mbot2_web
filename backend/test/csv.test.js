import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csvCell, csvLine } from '../src/csv.js';

for (const [input, out] of [['=1+1', "'=1+1"], ['+1', "'+1"], ['-1', "'-1"], ['@a', "'@a"], ['\tx', "'\tx"],
  ['a,b', '"a,b"'], ['a"b', '"a""b"'], [42, '42'], [-5, '-5'], [0, '0'], [null, ''], [undefined, ''], ['plain', 'plain'],
  ['ไทย', 'ไทย'], ['two\nlines', '"two\nlines"'], ['\rx', "\"'\rx\""], ['=HYPERLINK("x")', '"\'=HYPERLINK(""x"")"']]) {
  test(`csvCell ${JSON.stringify(input)}`, () => assert.equal(csvCell(input), out));
}

test('csvLine joins escaped cells with commas', () => {
  assert.equal(csvLine(['a', 1, null, '=x', 'b,c']), "a,1,,'=x,\"b,c\"");
});
