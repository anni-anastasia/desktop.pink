import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPath } from '../../server/paths.mjs';
import { accepts, cleanName, encodeAddress, findName, formatSize, freeName, pastedName } from './logic.mjs';

test('names of uploads are accepted by the server', () => {
  for (const [name, clean] of [['a b.png', 'a b.png'], ['_x.png', 'x.png'], ['..\\a/b:c.png', '-a-b-c.png'], ['.png', 'png'], ['x~', 'x'], ['', 'file'], ['a\n b.png', 'a- b.png'], ['Ä.JPG', 'Ä.JPG']]) {
    assert.equal(cleanName(name), clean, name);
    checkPath(cleanName(name));
  }
  const long = cleanName(`${'ä'.repeat(400)}.png`);
  assert.ok(long.endsWith('.png') && Buffer.byteLength(long) <= 200);
  checkPath(cleanName('a\ud800.png'));
});

test('free names, also in another case or Unicode form', () => {
  assert.equal(freeName(['a.png', 'A-2.PNG'], 'a.png'), 'a-3.png');
  assert.equal(freeName([], 'a.png'), 'a.png');
  assert.equal(findName(['A\u0308.png'], 'ä.png'), 'A\u0308.png');
});

test('images from the clipboard get a name with the time', () => {
  const now = new Date(2026, 0, 2, 3, 4, 5);
  assert.equal(pastedName('image.png', 'image/jpeg', now), 'image-2026-01-02-030405.jpg');
  assert.equal(pastedName('photo.png', 'image/png', now), 'photo.png');
});

test('addresses, types and sizes', () => {
  assert.equal(encodeAddress('a b/ä_(1)&#%.png'), 'a%20b/ä_%281%29%26%23%25.png');
  assert.ok(accepts(null, 'x.y') && accepts([], 'x') && accepts(['.png'], 'X.PNG') && !accepts(['.png'], 'x.gif'));
  assert.deepEqual([0, 999, 1536, 5 * 1024 ** 2, 2 * 1024 ** 3].map((n) => formatSize(n)), ['0 B', '999 B', '1.5 KB', '5 MB', '2 GB']);
  assert.equal(formatSize(1536, 'de'), '1,5 KB');
});
