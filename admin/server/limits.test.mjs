import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from './limits.mjs';
import { addressOf, isSecure, networkOf } from './request.mjs';

const make = (o) => createLimiter({ free: 3, max: 60_000, decay: 600_000, ...o });

test('The waiting time doubles up to its limit and is forgotten again', () => {
  const l = make();
  for (let i = 0; i < 3; i++) { assert.equal(l.wait('a', 0), 0); l.take('a', 0); }
  assert.equal(l.wait('a', 0), 0);
  let time = 0;
  const waits = [];
  for (let i = 0; i < 9; i++) {
    l.take('a', time);
    waits.push(l.wait('a', time) / 1000);
    time += l.wait('a', time);
  }
  assert.deepEqual(waits, [1, 2, 4, 8, 16, 32, 60, 60, 60]);
  assert.equal(l.wait('b', 0), 0);
  time += 20 * 600_000;
  for (let i = 0; i < 3; i++) l.take('a', time);
  assert.equal(l.wait('a', time), 0);
});

test('An attempt can be taken back', () => {
  const l = make({ free: 1 });
  l.take('a', 0);
  const undo = l.take('a', 0);
  assert.equal(l.wait('a', 0), 1000);
  undo();
  assert.equal(l.wait('a', 0), 0);
  l.take('a', 0);
  assert.equal(l.wait('a', 0), 1000);
});

test('A clock that was set back does not block for longer than the limit', () => {
  const l = make({ free: 0 });
  l.take('a', 1e12);
  assert.equal(l.wait('a', 1000), 0);
});

test('The memory is bounded', () => {
  const l = make({ size: 100 });
  for (let i = 0; i < 1000; i++) l.take(`a${i}`, 0);
  assert.equal(l.size, 100);
});

test('Addresses', () => {
  const req = (headers, remoteAddress = '10.0.0.1') => ({ headers, socket: { remoteAddress } });
  const f = { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' };
  assert.equal(addressOf(req(f), false), '10.0.0.1');
  assert.equal(addressOf(req(f), true), '2.2.2.2');
  assert.equal(addressOf(req({ 'x-forwarded-for': 'x\ny' }), true), '10.0.0.1');
  assert.equal(addressOf(req({}, '::ffff:10.0.0.2'), false), '10.0.0.2');
  assert.equal(networkOf('10.0.0.1'), '10.0.0.1');
  assert.equal(networkOf('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
  assert.equal(networkOf('2001:0db8::1'), '2001:db8:0:0::/64');
  assert.equal(networkOf('::1'), '0:0:0:0::/64');
  assert.equal(networkOf('64:ff9b::1.2.3.4'), '64:ff9b:0:0::/64');
});

test('What counts as secure', () => {
  const secure = (host, proto) => isSecure({ headers: { host, 'x-forwarded-proto': proto } });
  for (const h of ['localhost', 'localhost:8081', 'admin.localhost:1', '127.0.0.1:80', '[::1]:80']) assert.equal(secure(h), true, h);
  for (const h of ['example.org', 'localhost.example.org', '127.0.0.1.example.org', '192.168.1.2:8081']) assert.equal(secure(h), false, h);
  assert.equal(secure('example.org', 'https'), true);
});
