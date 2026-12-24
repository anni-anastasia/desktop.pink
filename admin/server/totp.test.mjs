import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base32, codeAt, findStep, fromBase32, newSecret, otpauth, stepOf } from './totp.mjs';

const SECRET = base32(Buffer.from('12345678901234567890'));

test('RFC 6238, appendix B (SHA-1)', () => {
  const vectors = { 59: '94287082', 1111111109: '07081804', 1111111111: '14050471', 1234567890: '89005924', 2000000000: '69279037', 20000000000: '65353130' };
  for (const [seconds, code] of Object.entries(vectors)) {
    assert.equal(codeAt(SECRET, stepOf(seconds * 1000), 8), code);
    assert.equal(codeAt(SECRET, stepOf(seconds * 1000)), code.slice(2));
  }
});

test('base32 (RFC 4648)', () => {
  assert.equal(base32(Buffer.from('foobar')), 'MZXW6YTBOI');
  assert.equal(fromBase32('MZXW6YTBOI').toString(), 'foobar');
  assert.throws(() => fromBase32('a1'));
  assert.match(newSecret(), /^[A-Z2-7]{32}$/);
  assert.notEqual(newSecret(), newSecret());
});

test('One step before and after is accepted, used steps are not', () => {
  const time = 1_800_000_000_000;
  const step = stepOf(time);
  for (const d of [-1, 0, 1]) assert.equal(findStep(SECRET, codeAt(SECRET, step + d), time), step + d);
  for (const d of [-2, 2]) assert.equal(findStep(SECRET, codeAt(SECRET, step + d), time), null);
  assert.equal(findStep(SECRET, codeAt(SECRET, step), time, step), null);
  assert.equal(findStep(SECRET, codeAt(SECRET, step - 1), time, step), null);
  assert.equal(findStep(SECRET, codeAt(SECRET, step + 1), time, step), step + 1);
  for (const code of ['', '12345', '1234567', 'abcdef', '１２３４５６']) assert.equal(findStep(SECRET, code, time), null);
});

test('Address for the app', () => {
  const uri = new URL(otpauth(SECRET));
  assert.equal(uri.protocol, 'otpauth:');
  assert.equal(uri.searchParams.get('issuer'), 'desktop.pink');
  assert.equal(uri.searchParams.get('secret'), SECRET);
});
