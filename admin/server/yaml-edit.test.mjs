import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import YAML from 'yaml';
import { applyChanges, editMarkdown, editYamlText, readMarkdown, readYamlText } from './yaml-edit.mjs';

const configs = fileURLToPath(new URL('../test/configs/', import.meta.url));
const real = (name) => readFileSync(configs + name, 'utf8');
const set = (path, value) => ({ path: path.split('.').map((k) => (/^\d+$/.test(k) ? Number(k) : k)), value });
const edit = (text, ...changes) => editYamlText(text, changes).text;

// Lines that are only in the old or only in the new text.
function diff(before, after) {
  const [a, b] = [before.split('\n'), after.split('\n')];
  const n = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = a[i] === b[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
  const lines = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) i++, j++;
    else if (j >= b.length || (i < a.length && n[i + 1][j] >= n[i][j + 1])) lines.push(`-${a[i++]}`);
    else lines.push(`+${b[j++]}`);
  }
  return lines;
}

test('real files: only the expected lines change', () => {
  const cases = {
    'site.yaml': [
      [[set('title', 'x')], ['-title: my desktop                   # browser tab, start menu, link previews', '+title: x                            # browser tab, start menu, link previews']],
      [[set('theme', { accent: '#ff00e1' })], ['-theme: pink', '+theme:', "+  accent: '#ff00e1'"]],
      [[set('background', { type: 'stars', density: 2 })], ['-background: stars', '+background:', '+  type: stars', '+  density: 2']],
      [[set('hidden', ['music'])], ['-hidden: []', '+hidden: [music]']],
      [[set('start_windows', ['projects', 'about'])], ['-  - about', '+  - about']],
      [[set('desktop.2', null)], ['-  - blog']],
      [[set('desktop.11', 'chess')], ['+  - chess']],
      [[set('dont_click', false)], ['+dont_click: false']],
    ],
    'music/config.yaml': [
      [[set('settings.background.volume', 0.25), set('settings.background.enabled', true)], [
        '-    enabled: false', '+    enabled: true',
        '-    volume: 0.3       # 0 to 1 (iPhones and iPads ignore it)', '+    volume: 0.25      # 0 to 1 (iPhones and iPads ignore it)']],
    ],
    'gallery/config.yaml': [[[set('settings.originals', null)], ['-  originals: false']]],
    'projects/config.yaml': [
      [[set('settings.items.0.tags', ['web'])], ['-      tags: [web, hobby]', '+      tags: [web]']],
      [[set('settings.items.2', { name: 'New', tags: ['1', 'b'] })], ['+', '+    - name: New', "+      tags: ['1', b]"]],
    ],
    'terminal/config.yaml': [[[set('settings.host', '404')], ['-  host: desktop     # name of the computer in the prompt', "+  host: '404'       # name of the computer in the prompt"]]],
    'about/config.yaml': [[[set('window.width', 500)], ['+  width: 500']]],
    'books/config.yaml': [[[set('window.title', 'C:\\X')], ['-  title: C:\\BOOKS', '+  title: C:\\X']]],
    'blog/config.yaml': [[[set('label', 'yes')], ['-label: Blog', "+label: 'yes'"]]],
    'github/config.yaml': [[[set('settings.forks', true)], ['-  forks: false      # true also shows forks', '+  forks: true       # true also shows forks']]],
    'now/config.yaml': [[[set('window.height', null)], ['-  height: 260']]],
    'socials/config.yaml': [
      [[set('settings.items.0.label', '@me')], ['-      label: "@you@mastodon.example"', '+      label: "@me"']],
      [[set('settings.items.2', null)], ['-', '-    - name: Mail', '-      url: mailto:you@example.org', '-      icon: mail']],
    ],
    'snake/config.yaml': [[[set('settings.speed', 10)], ['-  speed: 5       # 1 (slow) to 10 (fast)', '+  speed: 10      # 1 (slow) to 10 (fast)']]],
  };
  const files = globSync('**/*.yaml', { cwd: configs }).map((f) => f.replaceAll('\\', '/'));
  assert.deepEqual(files.filter((f) => !cases[f]), [], 'every real file needs a case');
  for (const [file, list] of Object.entries(cases)) {
    for (const [changes, expected] of list) {
      const before = real(file);
      const { text, values } = editYamlText(before, changes);
      const found = diff(before, text);
      assert.deepEqual(found.toSorted(), expected.toSorted(), `${file}\n${found.join('\n')}`);
      assert.deepEqual(YAML.parse(text), values);
      // The same with the line ends of Windows.
      assert.equal(editYamlText(before.replaceAll('\n', '\r\n'), changes).text, text.replaceAll('\n', '\r\n'));
    }
  }
});

test('texts that look like something else get quotes', () => {
  for (const s of ['', '404', '1.5', '1_000', '0x1f', '1e3', '12:30', '2026-12-31', 'yes', 'No', 'true', 'null', '~', '#ff00e1', 'a: b', 'a #b', '- a', '@me', ' a', 'a ', '*x', '&x', '!x', '{', '[', '%', '`', '|', '>', "it's", '"x"', 'x:', '---', 'a\tb', 'a\r\nb', 'a\u2028b', '\ufeffx']) {
    const text = edit('a: 1\n', set('a', s), set('b', [s]), set('c', { [s]: s }));
    assert.deepEqual(YAML.parse(text), { a: s, b: [s], c: { [s]: s } });
    if (/^[\d#ynt~]/i.test(s)) assert.match(text, /^a: ['"]/, s);
  }
  assert.equal(edit('a: 1\n', set('a', 'https://example.org/#x')), 'a: https://example.org/#x\n');
  assert.equal(edit('a: 1 # c\n', set('a', 'one\ntwo\n')), 'a: | # c\n  one\n  two\n');
  assert.equal(edit("a: 'x'\nb: \"y\"\n", set('a', 'q'), set('b', 'q')), "a: 'q'\nb: \"q\"\n");
  assert.equal(edit('a: x\n', set('a', 'é \ud800')), 'a: é \ufffd\n');
});

test('lists keep the comments of the entries that stay', () => {
  const text = 'l:\n  # about a\n  - a # 1\n\n  # Section\n\n  # about b\n  - b # 2\n\n  - c\n  # - off\nz: 1\n';
  assert.equal(edit(text, set('l', ['b', 'c', 'a'])), 'l:\n  # Section\n\n  # about b\n  - b # 2\n\n  - c\n\n  # about a\n  - a # 1\n  # - off\nz: 1\n');
  assert.equal(edit(text, set('l.1', null)), 'l:\n  # about a\n  - a # 1\n\n  # Section\n\n  - c\n  # - off\nz: 1\n');
  assert.equal(edit('l:\n  # head\n  - a\n  - b\n', set('l', ['b', 'a'])), 'l:\n  # head\n  - b\n  - a\n');
  assert.equal(edit('l:\n- a: 1 # x\n  b: 2\n- a: 2\n', set('l', [{ a: 2 }, { a: 1, b: 3 }])), 'l:\n- a: 2\n- a: 1 # x\n  b: 3\n');
  assert.equal(edit('l: [a, b, c] # x\n', set('l', ['c', 'a'])), 'l: [c, a] # x\n');
  assert.equal(edit('l: [\n  a, # x\n  b,\n]\n', set('l.2', 'c')), 'l: [\n  a, # x\n  b,\n  c,\n]\n');
  assert.equal(edit('l: [a]\n', set('l', [])), 'l: []\n');
});

test('maps: empty, commented out, first entry removed', () => {
  assert.equal(edit('# only\n# comments\n', set('a.b', 1)), '# only\n# comments\na:\n  b: 1\n');
  assert.equal(edit('', set('a', 1)), 'a: 1\n');
  assert.equal(edit('a: 1', set('b', 2)), 'a: 1\nb: 2');
  assert.equal(edit('a: 1\n', set('a', null)), '{}\n');
  assert.equal(edit('a: 1\nb: 2\nc: 3\n', set('a', null), set('b', null)), 'c: 3\n');
  assert.equal(edit('settings:\n  # user: x\nz: 1\n', set('settings.user', 'me')), 'settings:\n  # user: x\n  user: me\nz: 1\n');
  const empty = edit('s:  # c\n  # about a\n  a: 1\n', set('s.a', null));
  assert.equal(empty, 's: {}  # c\n  # about a\n');
  assert.equal(edit(empty, set('s.a', 2)), 's:     # c\n  # about a\n  a: 2\n');
  assert.equal(edit('f: {a: 1, b: }\n', set('f.b', 2), set('f.c', '#fff')), "f: {a: 1, b: 2, c: '#fff' }\n");
  assert.equal(edit('a: |\n  x\n  y\n\n# c\nb: 1\n', set('a', 'z')), 'a: z\n\n# c\nb: 1\n');
});

test('anchors: untouched ones stay, a changed one does not change its aliases', () => {
  assert.equal(edit('a: &x 1\nb: *x\nc: 1\n', set('c', 2)), 'a: &x 1\nb: *x\nc: 2\n');
  assert.equal(edit('a: &x 1\nb: *x\nc: *x\n', set('b', 2)), 'a: &x 1\nb: 2\nc: *x\n');
  assert.deepEqual(YAML.parse(edit('a: &x\n  k: 1\nb: *x\n', set('a.k', 2))), { a: { k: 2 }, b: { k: 1 } });
  assert.deepEqual(YAML.parse(edit('a: &x 1\nb: *x\n', set('a', null))), { b: 1 });
});

test('BOM, unusual keys and nothing to do', () => {
  assert.equal(edit('\ufeffa: 1\n', set('a', 2)), '\ufeffa: 2\n');
  const odd = 'a:   1\n\n\nb: "x"\n';
  assert.equal(edit(odd, set('a', 1), set('b', 'x'), set('nothing.here', null)), odd);
  assert.deepEqual(YAML.parse(edit('? x\n: y\nz: 1\n', set('x', 'q'), set('z', null))), { x: 'q' });
  assert.deepEqual(readYamlText('# nothing\n'), {});
});

test('errors name the line, and dangerous names are refused', () => {
  assert.throws(() => readYamlText('a: 1\na: 2\n'), (e) => e.status === 422 && e.code === 'yaml' && e.details.line === 2);
  assert.throws(() => edit('a: 1\na: 2\n', set('a', 3)), { code: 'yaml' });
  assert.throws(() => readYamlText('- a\n'), { code: 'yaml' });
  assert.throws(() => readYamlText('a: 1\n---\nb: 2\n'), { code: 'yaml' });
  assert.throws(() => readYamlText(`a: &a [x,x,x,x,x,x,x,x,x,x]\nb: &b [${'*a,'.repeat(20)}]\nc: &c [${'*b,'.repeat(20)}]\nd: [${'*c,'.repeat(20)}]\n`), { code: 'yaml' });
  for (const name of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => edit('', set(name, 1)), { status: 400 });
    assert.throws(() => edit('', { path: ['a', name, 'x'], value: 1 }), { status: 400 });
    assert.throws(() => edit('', { path: ['a'], value: [JSON.parse(`{"${name}": 1}`)] }), { status: 400 });
  }
  assert.equal({}.x, undefined);
  for (const change of [{}, { path: [] }, { path: 'a' }, { path: [1.5], value: 1 }, { path: ['a', 'b'], value: 1 }, { path: ['l', 5], value: 1 }, { path: ['l', 'x'], value: 1 }, { path: ['z'], value: NaN }]) {
    assert.throws(() => edit('a: text\nl: [x]\n', change), { status: 400 }, JSON.stringify(change));
  }
  assert.throws(() => applyChanges({}, 'x'), { status: 400 });
});

test('Markdown headers', () => {
  const post = real('blog/posts/_template/index.md');
  const r = editMarkdown(post, [set('date', '2027-01-01'), set('tags', ['a, b']), set('cover', 'i.png')], undefined);
  assert.deepEqual(diff(post, r.text).toSorted(), ['-date: 2026-12-31', '-tags: [example]', '+date: 2027-01-01', "+tags: ['a, b']", '+cover: i.png'].toSorted());
  assert.equal(String(readMarkdown(r.text).header.date), '2027-01-01');
  assert.equal(editMarkdown(post, [], undefined).text, post);
  assert.equal(editMarkdown(post, [], 'New\n').text, post.replace('Your text.\n', 'New\n'));

  const windows = `\ufeff${post.replaceAll('\n', '\r\n')}`;
  assert.equal(editMarkdown(windows, [], 'Your text.\n').text, windows);
  assert.equal(editMarkdown(windows, [set('title', 'x')], 'a\nb\n').text, `\ufeff${post.replace('Title of the post', 'x').replace('Your text.\n', 'a\nb\n').replaceAll('\n', '\r\n')}`);

  assert.equal(editMarkdown('', [set('title', 'A'), set('date', '2026-12-24')], 'Hi\n').text, '---\ntitle: A\ndate: 2026-12-24\n---\nHi\n');
  assert.equal(editMarkdown('Hi\n', [], 'Ho\n').text, 'Ho\n');
  assert.equal(editMarkdown('---\na: 1\n---', [], 'Ho').text, '---\na: 1\n---\nHo');
  assert.equal(editMarkdown('---\n---\nHi', [set('a', 1)]).text, '---\na: 1\n---\nHi');
  assert.throws(() => editMarkdown('---\ntitle: x\n', [set('title', 'y')]), { code: 'yaml' });
  assert.throws(() => readMarkdown('---\na: 1\na: 2\n---\n'), (e) => e.details.line === 3);

  const long = `---\n${Array.from({ length: 30_000 }, (_, i) => `k${i}: 1`).join('\n')}\n---\n`;
  const aliases = `---\na: &a [x]\nb: [${Array(50).fill('*a').join(', ')}]\n---\n`;
  for (const text of [long, aliases]) {
    const start = performance.now();
    assert.throws(() => readMarkdown(text), { code: 'yaml' });
    assert.throws(() => editMarkdown(text, [set('title', 'x')]), { code: 'yaml' });
    assert.ok(performance.now() - start < 1000);
  }
});

test('random changes always give exactly the expected values', () => {
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let q = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q;
    return ((q ^ (q >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const some = (make) => Array.from({ length: Math.floor(random() * 4) }, make);
  const value = (depth = 0) => {
    const r = random();
    if (r < 0.5 || depth > 2) return pick(['', 'a', '404', '#fff', 'a: b', "it's", 'a\nb', '  x\ny', 'a\n\n', '- x', '[a]', '# c\nd', 'x '.repeat(60), 3, 0.5, true]);
    return r < 0.75 ? some(() => value(depth + 1)) : Object.fromEntries(some(() => [pick(['a', 'b', '404', 'x y', 'on']), value(depth + 1)]));
  };
  const paths = (v, p = []) => [...(p.length ? [p] : []), ...(v && typeof v === 'object' ? Object.keys(v).flatMap((k) => paths(v[k], [...p, Array.isArray(v) ? Number(k) : k])) : [])];
  const texts = [
    ...globSync('**/*.yaml', { cwd: configs }).map(real),
    'a: &x foo  # c\nb: *x\nc:   # hi\n  # in\nd: |\n  text\n\ns:\n  - x # one\n  # lead\n  - name: q\n    k: [a, b]\n  - - z\nf: {a: 1, b: }\ng: "multi\n  line"\ni: &m\n  k: 1\n',
    's:\n- a\n- b: 1\n  c: >-\n    folded\n    text\n\n# x\n- [\n    a, # one\n    b,\n  ]\n-\n- |+\n  keep\n\nt:\n    deep:\n        - x\n\n        # y\n        - z\n',
  ];
  for (let n = 0; n < 1500; n++) {
    let text = pick(texts);
    for (let round = 0; round < 3; round++) {
      const before = readYamlText(text);
      const all = paths(before);
      const changes = [{ path: random() < 0.8 && all.length ? pick(all) : ['new'], value: random() < 0.2 ? null : value() }];
      const expected = applyChanges(before, changes);
      const r = editYamlText(text, changes);
      assert.deepEqual(YAML.parse(r.text) ?? {}, expected);
      text = r.text;
    }
  }
});
