import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChanges, changesBetween, entryTitle, getAt, hasProblem, keyOf, move, newEntry, parseNumber, placeProblems, problemsBelow, same, setAt,
} from './logic.mjs';

const field = (name, type, extra = {}) => ({ path: name.split('.'), type, widget: 'input', label: name, show: true, required: false, ...extra });

test('setAt: copies, creates maps, removes keys', () => {
  const before = { a: { b: 1 }, other: [1] };
  const after = setAt(before, ['a', 'c', 'd'], 2);
  assert.deepEqual(after, { a: { b: 1, c: { d: 2 } }, other: [1] });
  assert.deepEqual(before, { a: { b: 1 }, other: [1] });
  assert.equal(after.other, before.other);
  assert.deepEqual(setAt(after, ['a', 'b'], undefined).a, { c: { d: 2 } });
  assert.deepEqual(setAt({ l: ['x', 'y'] }, ['l', 1], 'z'), { l: ['x', 'z'] });
  assert.equal(getAt({ l: [{ n: 5 }] }, ['l', 0, 'n']), 5);
  assert.equal(getAt({}, ['l', 0, 'n']), undefined);
});

test('changesBetween: only what is different, null removes', () => {
  const before = { a: 1, b: { c: 2, d: 3 }, unknown: { x: [1] } };
  assert.deepEqual(changesBetween(before, structuredClone(before)), []);
  assert.deepEqual(changesBetween(before, { a: 1, b: { c: 5 }, unknown: { x: [1] }, e: false }), [
    { path: ['b', 'c'], value: 5 }, { path: ['b', 'd'], value: null }, { path: ['e'], value: false },
  ]);
  assert.deepEqual(changesBetween({}, { b: { c: 1 } }), [{ path: ['b'], value: { c: 1 } }]);
  assert.deepEqual(changesBetween({ a: null }, {}), []);
  assert.deepEqual(changesBetween({}, { b: { c: {} } }), [], 'an empty map is nothing');
  assert.deepEqual(changesBetween({}, { l: [] }), [{ path: ['l'], value: [] }], 'an empty list is a value');
});

test('changesBetween: fields of entries, but whole lists after moving, adding and removing', () => {
  const [a, b, c] = [{ n: 'a', x: 1 }, { n: 'b' }, { n: 'c' }];
  const l = (...list) => ({ l: list });
  assert.deepEqual(changesBetween(l(a, b), l({ n: 'a' }, { n: 'B' })), [{ path: ['l', 0, 'x'], value: null }, { path: ['l', 1, 'n'], value: 'B' }]);
  for (const after of [l(b, a), l(a, b, c), l(a), l({ ...b, y: 1 }, a), l(a, 'text')]) {
    assert.deepEqual(changesBetween(l(a, b), after), [{ path: ['l'], value: after.l }]);
  }
  assert.deepEqual(changesBetween(l('a', 'b'), l('a', 'c')), [{ path: ['l'], value: ['a', 'c'] }]);
  assert.deepEqual(changesBetween(l(a, b), l(a, { n: 'B' }), { wholeLists: true }), [{ path: ['l'], value: [a, { n: 'B' }] }]);
});

test('changesBetween and applyChanges belong together', () => {
  const before = { a: 1, l: [{ n: 1, t: ['x'] }, { n: 2 }], m: { k: 'v' } };
  for (const after of [{}, { a: 2, l: [{ n: 2 }], m: { k: 'v', z: 1 } }, { a: 1, l: [{ n: 1, t: ['y', 'x'] }, { n: 2, s: true }] }]) {
    for (const wholeLists of [false, true]) {
      const result = applyChanges(before, changesBetween(before, after, { wholeLists }));
      assert.ok(same(result, after), JSON.stringify(result));
    }
  }
});

test('lists: move, new entries, titles', () => {
  assert.deepEqual(move(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(move(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(newEntry({ type: 'map' }), {});
  assert.equal(newEntry({ type: 'number', min: 3 }), 3);
  assert.equal(newEntry({ type: 'number', max: -2 }), -2);
  assert.equal(newEntry({ type: 'choice', options: [{ value: 'x' }] }), 'x');
  const of = { type: 'map', fields: [field('url', 'link'), field('name', 'text')] };
  assert.equal(entryTitle({ url: 'https://a.b', name: 'Name' }, of), 'Name');
  assert.equal(entryTitle({ url: 'https://a.b', name: ' ' }, of), 'https://a.b');
  assert.equal(entryTitle({}, of), '');
  assert.equal(entryTitle('x'.repeat(80)).length, 60);
});

test('problems find their field, the rest goes to the top', () => {
  const sections = [{ fields: [
    field('background', 'map', { fields: [field('volume', 'number')] }),
    field('hidden', 'text', { show: false }),
    field('deep.name', 'text'),
    field('tags', 'list', { widget: 'tags', of: field('', 'text') }),
    field('items', 'list', { widget: 'list', of: field('', 'map', { path: [], fields: [field('name', 'text')] }) }),
  ] }];
  const at = (...path) => {
    const { fields, top } = placeProblems(sections, [{ path, message: 'm' }]);
    return top.length ? 'top' : JSON.parse(Object.keys(fields)[0]).join('/');
  };
  assert.equal(at('background', 'volume'), 'background/volume');
  assert.equal(at('background', 'other'), 'background');
  assert.equal(at('deep', 'name'), 'deep/name');
  assert.equal(at('items', 1, 'name'), 'items/1/name');
  assert.equal(at('items', '1', 'other'), 'items/1');
  assert.equal(at('items'), 'items');
  assert.equal(at('tags', 0), 'tags');
  for (const path of [[], ['hidden'], ['unknown'], ['deep']]) assert.equal(at(...path), 'top');

  const placed = placeProblems(sections, [{ path: ['items', 1, 'name'], message: 'm' }]);
  assert.deepEqual(placed.fields[keyOf(['items', 1, 'name'])], ['m']);
  assert.ok(hasProblem(placed, ['items']) && hasProblem(placed, ['items', 1]));
  assert.ok(!hasProblem(placed, ['items', 0]));
  assert.deepEqual(problemsBelow([{ path: ['settings', 'a'], message: 'x' }, { path: ['icon'], message: 'y' }], ['settings']), [{ path: ['a'], message: 'x' }]);
});

test('parseNumber: comma, empty, and nothing gets lost', () => {
  assert.equal(parseNumber('0,5'), 0.5);
  assert.equal(parseNumber(' -3 '), -3);
  assert.equal(parseNumber('5.'), 5);
  assert.equal(parseNumber(''), undefined);
  for (const text of ['abc', '1e5x', '-', '1.2.3']) assert.equal(parseNumber(text), text);
});
