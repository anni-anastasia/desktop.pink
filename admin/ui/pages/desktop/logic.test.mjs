import assert from 'node:assert/strict';
import test from 'node:test';
import { freeName, indexAt, lists, merge, place, position, sameOrder, slug, step } from './logic.mjs';

const items = (text) => text.split(' ').map((s) => ({ id: s[0], state: { undefined: 'shown', h: 'hidden', o: 'off' }[s[1]] }));
const ids = (list) => list.map((i) => i.id + { shown: '', hidden: 'h', off: 'o' }[i.state]).join(' ');

test('place and step', () => {
  const all = items('a b c dh eo');
  assert.equal(ids(place(all, 'a', 'shown', 2)), 'b c a dh eo');
  assert.equal(ids(place(all, 'c', 'shown', 0)), 'c a b dh eo');
  assert.equal(ids(place(all, 'e', 'shown', 1)), 'a e b c dh');
  assert.equal(ids(place(all, 'a', 'hidden')), 'b c dh ah eo');
  assert.equal(ids(place(all, 'x', 'shown')), 'a b c dh eo');
  assert.equal(ids(step(all, 'b', -1)), 'b a c dh eo');
  assert.equal(ids(step(all, 'b', 1)), 'a c b dh eo');
  assert.equal(step(all, 'a', -1), all);
  assert.equal(step(all, 'c', 1), all);
  assert.deepEqual(position(all, 'c'), { index: 2, count: 3 });
  assert.deepEqual(lists(all), { desktop: ['a', 'b', 'c'], hidden: ['d'] });
});

test('merge keeps the unsaved order, new and deleted icons follow the server', () => {
  const merged = merge(items('c a b dh'), items('a b n dh eo'));
  assert.equal(ids(merged), 'a b n dh eo');
  assert.equal(ids(merge(items('b ah'), items('a b'))), 'b ah');
  assert.ok(sameOrder(items('a bo co'), items('a co bo')) && !sameOrder(items('a b'), items('b a')));
});

test('indexAt: rows like in a text', () => {
  const box = (left, top) => ({ left, right: left + 10, top, bottom: top + 10 });
  const boxes = [box(0, 0), box(10, 0), box(0, 10)];
  assert.deepEqual([[1, 5], [8, 5], [18, 5], [2, 15], [9, 15], [50, 50], [5, -5]].map(([x, y]) => indexAt(boxes, x, y)), [0, 1, 2, 2, 3, 3, 0]);
  assert.equal(indexAt([], 1, 1), 0);
});

test('names for the address', () => {
  assert.deepEqual(['Über mich!', ' Café  & Bar ', '日本', '--A--'].map(slug), ['ueber-mich', 'cafe-bar', '', 'a']);
  assert.equal(freeName('music', ['music', 'Music-2']), 'music-3');
  assert.equal(freeName('new', ['music']), 'new');
});
