import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, shorten } from './diff.mjs';

const show = (lines) => lines.map((l) => ({ same: ' ', add: '+', remove: '-' })[l.kind] + l.text).join('|');

test('compare: added, removed and changed lines', () => {
  assert.equal(show(compare('a\nb\nc\n', 'a\nx\nc\n')), ' a|-b|+x| c');
  assert.equal(show(compare('a\nc', 'a\nb\nc')), ' a|+b| c');
  assert.equal(show(compare('', 'a\n')), '+a');
  assert.equal(show(compare('a\r\nb\r\n', 'a\nb\n')), ' a| b');
  assert.equal(show(compare('a\na\na', 'a')), ' a|-a|-a');
  assert.equal(show(compare('1\n2\n3\n4', '2\n3\n5\n4')), '-1| 2| 3|+5| 4');
});

test('compare: both texts can be read from the result, also for large ones', () => {
  const a = Array.from({ length: 3000 }, (_, i) => `line ${i * 7 % 50}`);
  const b = Array.from({ length: 2900 }, (_, i) => `line ${i * 11 % 50}`);
  const lines = compare(a.join('\n'), b.join('\n'));
  assert.deepEqual(lines.filter((l) => l.kind !== 'add').map((l) => l.text), a);
  assert.deepEqual(lines.filter((l) => l.kind !== 'remove').map((l) => l.text), b);
});

test('shorten: only the lines around a change', () => {
  const lines = compare('1\n2\n3\n4\n5\n6\n7', '1\n2\n3\n4\n5\n6\nx');
  assert.deepEqual(shorten(lines, 1).map((l) => l.count ?? l.text), [5, '6', '7', 'x']);
  assert.deepEqual(shorten(compare('a', 'a')), [{ kind: 'gap', count: 1 }]);
});
