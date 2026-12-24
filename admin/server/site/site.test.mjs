import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import YAML from 'yaml';
import { buildTo } from '../../../generator/build.mjs';
import { ContentError } from '../../../generator/content.mjs';
import { includedModules } from '../../test/modules.mjs';
import { createHttpServer } from '../http.mjs';
import createRoutes from '../routes/site.mjs';
import { createStore } from '../store.mjs';

const real = fileURLToPath(new URL('../../test/configs/', import.meta.url));
const modulesDir = fileURLToPath(new URL('../../../modules/', import.meta.url));

// The real HTTP server, only without a login. files replaces the content of configs/.
async function setup(t, { files, modules = modulesDir } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'admin-site-'));
  const config = { contentDir: path.join(root, 'configs'), dataDir: path.join(root, 'data'), uiDir: path.join(root, 'ui'), modulesDir: modules, maxUpload: 5_000_000 };
  if (!files) await fs.cp(real, config.contentDir, { recursive: true });
  for (const [name, data] of Object.entries(files ?? {})) {
    await fs.mkdir(path.dirname(path.join(config.contentDir, name)), { recursive: true });
    await fs.writeFile(path.join(config.contentDir, name), data);
  }
  await fs.mkdir(path.join(root, 'shell'));
  await fs.writeFile(path.join(root, 'shell/index.html'), '<html lang="en"><head><!--head--></head><body><!--boot--><!--fallback--></body></html>');
  const store = createStore(config);
  await store.init();
  const auth = { routes: [], session: async () => ({ state: 'ok' }) };
  const server = createHttpServer({ config, auth, log() {}, routes: createRoutes({ config, store, auth, log() {} }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => { server.close(r); });
    await fs.rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, headers = {}) => {
    const raw = body instanceof Uint8Array;
    const r = await fetch(base + url, {
      method, headers: { Origin: base, ...(body === undefined ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }), ...headers },
      body: body === undefined || raw ? body : JSON.stringify(body),
    });
    const text = await r.text();
    const json = /json/.test(r.headers.get('content-type') ?? '') ? JSON.parse(text) : { text };
    return { status: r.status, code: json.error?.code, details: json.error?.details, ...json };
  };
  const file = (name) => path.join(config.contentDir, name);
  return {
    config, store, call, file, base,
    read: (name) => fs.readFile(file(name), 'utf8'),
    write: (name, data) => fs.writeFile(file(name), data),
    exists: (name) => fs.access(file(name)).then(() => true, () => false),
    build: () => buildTo({ contentDir: config.contentDir, shellDir: path.join(root, 'shell'), cacheDir: path.join(root, 'cache'), modulesDir: modules }, path.join(root, 'out')),
    change: async (changes) => call('PUT', '/api/site', { changes, version: (await call('GET', '/api/site')).version }),
  };
}
const paths = (r) => r.details?.problems.map((p) => p.path.join('.'));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/* ---------- site.yaml ---------- */

test('site: read, change, keep comments, build', async (t) => {
  const s = await setup(t);
  const got = await s.call('GET', '/api/site');
  assert.equal(got.values.title, 'my desktop');
  assert.ok(got.options.presets.pink && got.options.tokens.includes('star_3') && got.options.strings.de.start);
  assert.equal(got.options.icons.find((i) => i.id === 'about').label, 'About me');
  const put = await s.change([{ path: ['title'], value: 'New' }, { path: ['theme'], value: { preset: 'mint', accent: '#ff8800' } }, { path: ['background'], value: { type: 'stars', density: 2 } }]);
  assert.equal(put.status, 200);
  assert.ok(put.change);
  assert.equal(put.values.theme.accent, '#ff8800');
  const text = await s.read('site.yaml');
  for (const c of ['# browser tab, start menu, link previews', '# Phones open only the first one.', '# blocklist: _private/blocklist.txt']) assert.ok(text.includes(c), c);
  await s.build();
});

test('site: problems have the path of their field', async (t) => {
  const s = await setup(t);
  const cases = [
    [['title'], null, 'title'], [['url'], 'example.org', 'url'], [['theme'], 'blue', 'theme'], [['theme'], { preset: 'x' }, 'theme.preset'],
    [['theme'], { accent: 'red' }, 'theme.accent'], [['background'], 'clouds', 'background'], [['background'], { type: 'stars', density: 9 }, 'background.density'],
    [['background'], { type: 'stars', shooting_stars: 'yes' }, 'background.shooting_stars'], [['background'], { type: 'image' }, 'background.image'],
    [['background'], { type: 'image', image: '../x.png' }, 'background.image'], [['background'], { type: 'image', image: '_private/x.png' }, 'background.image'],
    [['start_windows'], ['about', 'nope'], 'start_windows.1'], [['desktop'], ['about', 'about', 'projects'], 'desktop.1'], [['strings'], ['x'], 'strings'],
    [['blocklist'], '../../etc/passwd', 'blocklist'], [['blocklist'], '_private/blocklist.txt', 'blocklist'], [['nonsense'], 1, 'nonsense'],
  ];
  const before = await s.read('site.yaml');
  for (const [at, value, expected] of cases) {
    const r = await s.change([{ path: at, value }]);
    assert.equal(r.status, 422, expected);
    assert.deepEqual(paths(r), [expected]);
  }
  assert.equal(await s.read('site.yaml'), before);
  const de = await s.call('PUT', '/api/site', { changes: [{ path: ['title'], value: null }], version: (await s.call('GET', '/api/site')).version }, { 'X-Lang': 'de' });
  assert.equal(de.details.problems[0].message, '"title" fehlt');
});

test('site: attacks and conflicts', async (t) => {
  const s = await setup(t);
  const { version } = await s.call('GET', '/api/site');
  for (const at of [['__proto__', 'x'], ['constructor'], ['strings', '__proto__', 'x'], ['theme', 'prototype'], [], 'title', null]) {
    assert.equal((await s.call('PUT', '/api/site', { changes: [{ path: at, value: 'x' }], version })).code, 'bad_request');
  }
  assert.equal((await s.call('PUT', '/api/site', { version })).code, 'bad_request');
  assert.equal({}.x, undefined);
  assert.equal((await s.call('PUT', '/api/site', { changes: [{ path: ['title'], value: 'x' }] })).code, 'bad_request');
  await s.write('site.yaml', `${await s.read('site.yaml')}\nown_key: 5\n`);
  assert.equal((await s.call('PUT', '/api/site', { changes: [{ path: ['title'], value: 'x' }], version })).code, 'conflict');
  assert.equal((await s.change([{ path: ['title'], value: 'x' }])).values.own_key, 5);
  assert.equal((await s.change([{ path: ['own_key'], value: 6 }])).code, 'invalid');
  assert.equal((await s.change([{ path: ['own_key'], value: null }])).status, 200);
  assert.equal((await s.call('PUT', '/api/site', { changes: [], version }, { Origin: 'http://evil.example' })).code, 'bad_origin');
});

test('site: an old mistake somewhere else does not stop a repair', async (t) => {
  const s = await setup(t, { files: { 'site.yaml': 'url: nope\ntheme: blue\n' } });
  assert.equal((await s.change([{ path: ['title'], value: 'A' }])).status, 200);
  assert.equal((await s.change([{ path: ['url'], value: 'https://a.example' }])).status, 200);
  assert.equal((await s.change([{ path: ['theme'], value: 'mint' }])).status, 200);
  await s.build();
});

test('site: the check agrees with the generator', async (t) => {
  const s = await setup(t);
  await s.write('bg.png', PNG);
  const values = {
    title: ['x', 5, '', ' ', null, ['a'], {}], url: ['https://a.example/b', 'http://a', 'https://a:99999', 'https://[', 'https://a%', 'ftp://a', 'https://a.example/?x', 5, null],
    theme: ['amber', 'blue', {}, { preset: 'mint' }, { preset: 'x' }, { accent: '#12' }, { accent: '#123' }, { star_1: 5 }, { nope: 1 }, [], 7, null],
    background: ['stars', 'color', 'image', 'x', {}, { density: 4 }, { density: 4.1 }, { density: '1' }, { speed: -1 }, { pixel_size: 1 }, { pixel_size: 2 },
      { type: 'color', density: 99 }, { type: 'image', image: 'bg.png' }, { type: 'image', image: 'bg.png', tile: 1 }, { type: 'image', image: 'no.png' }, { type: 'image', image: 'site.yaml' }, { tile: 'x' }, { nope: 1 }, [], 5, null],
    desktop: [['about', 'projects'], ['projects'], [], ['about', 'x'], ['about', 'about'], 'about', null], hidden: [['music'], ['x'], ['music', 'music'], {}, null],
    start_windows: [[], ['about'], ['x'], ['about', 'about'], 'about', null], dont_click: [false, true, 'x', [], ['a', 'b'], null],
    strings: [{ start: 'GO' }, { nope: 'x' }, {}, [], 'x', null], lang: ['de', 'fr', null], description: ['x', 5, null], blocklist: ['x.txt', '_private/blocklist.txt', null],
  };
  const original = await s.read('site.yaml');
  for (const [key, list] of Object.entries(values)) {
    for (const value of list) {
      const r = await s.change([{ path: [key], value }]);
      // The same change by hand, checked by a real build.
      const site = YAML.parse(original);
      if (value === null) delete site[key]; else site[key] = value;
      await s.write('site.yaml', YAML.stringify(site));
      const error = await s.build().then(() => null, (e) => e);
      assert.ok(!error || error instanceof ContentError, error?.stack);
      assert.equal(r.status, error ? 422 : 200, `${key}: ${JSON.stringify(value)}: ${JSON.stringify(r.details)} / ${error?.message}`);
      await s.write('site.yaml', original);
    }
  }
});

test('theme: colors and warnings of values that are not saved', async (t) => {
  const s = await setup(t);
  const good = await s.call('POST', '/api/theme', { theme: { preset: 'pink', accent: '#ff8800' } });
  assert.equal(good.colors.titlebar_1, '#ff8800');
  assert.deepEqual(good.problems, []);
  const bad = await s.call('POST', '/api/theme', { theme: { text: '#0a0512', accent: 'x' } });
  assert.deepEqual(bad.problems.map((p) => p.path), [['accent']]);
  assert.ok(bad.warnings.length && bad.colors);
});

/* ---------- Blocklist, favicon ---------- */

test('blocklist: the file first, then the key', async (t) => {
  const s = await setup(t);
  const first = await s.call('GET', '/api/blocklist');
  assert.deepEqual([first.text, first.version, first.active], ['', null, false]);
  const on = await s.call('PUT', '/api/blocklist', { text: 'secretword\n', version: null, active: true });
  assert.equal(on.status, 200);
  assert.ok(on.active && on.version && on.change);
  assert.match(await s.read('site.yaml'), /^blocklist: _private\/blocklist\.txt$/m);
  assert.equal(await s.read('_private/blocklist.txt'), 'secretword\n');
  await s.build();
  await s.change([{ path: ['title'], value: 'My secretword' }]);
  await assert.rejects(s.build(), /secretword/);
  assert.equal((await s.call('PUT', '/api/blocklist', { text: 'x', version: null, active: true })).code, 'conflict');
  assert.equal((await s.call('PUT', '/api/blocklist', { text: 'x', active: 'yes', version: on.version })).code, 'bad_request');
  const off = await s.call('PUT', '/api/blocklist', { text: 'secretword\n', version: on.version, active: false });
  assert.equal(off.active, false);
  assert.equal(await s.read('_private/blocklist.txt'), 'secretword\n');
  await s.build();
});

test('blocklist: an empty list can be active, another file is never opened', async (t) => {
  const s = await setup(t);
  assert.equal((await s.call('PUT', '/api/blocklist', { text: '', version: null, active: true })).status, 200);
  await s.build();
  await s.write('site.yaml', 'title: T\nurl: https://a.example\nblocklist: blog/config.yaml\n');
  const got = await s.call('GET', '/api/blocklist');
  assert.equal(got.other, 'blog/config.yaml');
  assert.equal(got.text, '');
  assert.equal((await s.call('PUT', '/api/blocklist', { text: 'a', version: got.version, active: true })).active, true);
  assert.match(await s.read('site.yaml'), /_private/);
});

test('favicon: types, size, and one file only', async (t) => {
  const s = await setup(t);
  assert.equal((await s.call('GET', '/api/favicon')).name, null);
  assert.match((await s.call('GET', '/api/favicon/image')).text, /<svg/);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
  assert.equal((await s.call('PUT', '/api/favicon?type=svg', svg)).name, 'favicon.svg');
  const png = await s.call('PUT', '/api/favicon?type=png', PNG);
  assert.equal(png.name, 'favicon.png');
  assert.ok(png.change);
  assert.equal(await s.exists('favicon.svg'), false);
  assert.ok((await s.store.history()).some((e) => e.path === 'favicon.svg' && e.kind === 'deleted'));
  for (const type of ['html', 'jpg', '', '../x', 'svg/../../x', 'constructor']) assert.equal((await s.call('PUT', `/api/favicon?type=${encodeURIComponent(type)}`, PNG)).code, 'file_type');
  assert.equal((await s.call('PUT', '/api/favicon?type=svg', PNG)).code, 'wrong_picture');
  assert.equal((await s.call('PUT', '/api/favicon?type=png', Buffer.alloc(1024 * 1024 + 1))).code, 'too_large');
  assert.equal((await s.call('GET', '/api/favicon')).name, 'favicon.png');
  await s.build();
  assert.equal((await s.call('DELETE', '/api/favicon')).name, null);
  assert.equal((await s.call('DELETE', '/api/favicon')).status, 404);
});

/* ---------- Icons ---------- */

const small = {
  'site.yaml': '# top\ntitle: T\nurl: https://a.example\ndesktop:\n  - b   # second letter\n  - a\n  - m\nhidden: [m]\nstart_windows: [a, b]\ndont_click: [a, b]\n',
  'a/config.yaml': 'use: text\nlabel: A\nicon: github\n', 'a/content.md': 'A', 'b/config.yaml': 'use: text\nicon: ☕\n', 'b/content.md': 'B',
  'm/config.yaml': 'use: text\n', 'm/content.md': 'M', 'off/config.yaml': 'use: text\nenabled: false\n', 'off/content.md': 'O',
};

test('icons: order, state, and mistakes stay with their icon', async (t) => {
  const s = await setup(t, { files: {
    ...small, 'bad/config.yaml': 'use: text\n  label: x\n', 'empty/config.yaml': '', 'gone/config.yaml': 'use: nothing\n', 'noicon/config.yaml': 'use: text\nicon: doesnotexist\n',
    'media/config.yaml': 'use: text\n', 'icons/x.png': PNG, 'folder/x.txt': 'x',
  } });
  const { icons, version } = await s.call('GET', '/api/icons');
  assert.ok(version);
  assert.deepEqual(icons.slice(0, 3).map((i) => [i.id, i.state]), [['b', 'shown'], ['a', 'shown'], ['m', 'hidden']]);
  const by = Object.fromEntries(icons.map((i) => [i.id, i]));
  assert.equal(by.off.state, 'off');
  assert.ok(by.a.icon.path && by.b.icon.text === '☕');
  assert.deepEqual([by.a.label, by.b.label, by.a.problem], ['A', 'b', undefined]);
  for (const id of ['bad', 'empty', 'gone', 'noicon', 'media']) assert.ok(by[id].problem, id);
  assert.match(by.bad.problem, /^bad\/config\.yaml, line \d+: [^\n]+$/);
  assert.ok(!by.icons && !by.folder);
  assert.ok(!JSON.stringify(icons).includes(s.config.contentDir));
});

test('icons: a broken module does not break the lists', async (t) => {
  const modules = await fs.mkdtemp(path.join(os.tmpdir(), 'admin-modules-'));
  t.after(() => fs.rm(modules, { recursive: true, force: true }));
  await fs.cp(path.join(modulesDir, 'text'), path.join(modules, 'text'), { recursive: true });
  await fs.mkdir(path.join(modules, 'broken'));
  await fs.writeFile(path.join(modules, 'broken/module.mjs'), 'export default {');
  const s = await setup(t, { modules, files: { ...small, 'broken/config.yaml': 'label: X\n' } });
  assert.ok((await s.call('GET', '/api/icons')).icons.find((i) => i.id === 'broken').problem);
  const list = (await s.call('GET', '/api/modules')).modules;
  assert.deepEqual(list.map((m) => [m.name, !!m.problem]), [['broken', true], ['text', false]]);
  assert.equal((await s.call('POST', '/api/icons', { id: 'n', use: 'broken', label: 'N' })).status, 422);
  assert.equal(await s.exists('n'), false);
});

test('desktop: order, states, comments and start windows', async (t) => {
  const s = await setup(t, { files: small });
  const { version } = await s.call('GET', '/api/icons');
  const r = await s.call('PUT', '/api/desktop', { desktop: ['a', 'off'], hidden: ['m'], version });
  assert.equal(r.status, 200);
  assert.ok(r.change && r.version !== version);
  const site = YAML.parse(await s.read('site.yaml'));
  assert.deepEqual([site.desktop, site.hidden, site.start_windows, site.dont_click], [['a', 'off'], ['m'], ['a'], ['a', 'b']]);
  assert.match(await s.read('site.yaml'), /^# top/);
  assert.ok(!(await s.read('off/config.yaml')).includes('enabled'));
  assert.deepEqual((await s.call('GET', '/api/icons')).icons.map((i) => [i.id, i.state]), [['a', 'shown'], ['off', 'shown'], ['m', 'hidden'], ['b', 'off']]);
  await s.build();
  assert.equal((await s.call('PUT', '/api/desktop', { desktop: ['a'], hidden: [], version })).code, 'conflict');
  assert.equal((await s.call('PUT', '/api/desktop', { desktop: ['a'], hidden: [] })).code, 'bad_request');
  assert.equal((await s.call('PUT', '/api/desktop', { desktop: 'a', hidden: [], version: r.version })).code, 'bad_request');
  for (const desktop of [['nope'], ['a', 'a'], ['../a'], [{}], [null], ['__proto__']]) {
    assert.equal((await s.call('PUT', '/api/desktop', { desktop, hidden: [], version: r.version })).code, 'invalid');
  }
});

test('desktop: comments of moved icons stay, missing folders are named and removed', async (t) => {
  const s = await setup(t, { files: { ...small, 'site.yaml': 'title: T\nurl: https://a.example\ndesktop:\n  - b   # second letter\n  - a\n  - lost\n' } });
  const { version, missing } = await s.call('GET', '/api/icons');
  assert.deepEqual(missing, ['lost']);
  assert.equal((await s.call('PUT', '/api/desktop', { desktop: ['a', 'b'], hidden: [], version })).status, 200);
  assert.match(await s.read('site.yaml'), /- b +# second letter/);
  assert.ok(!(await s.read('site.yaml')).includes('hidden'));
  await s.build();
});

test('new icon: the next build works for every module', async (t) => {
  const s = await setup(t);
  const names = await includedModules(modulesDir);
  const modules = (await s.call('GET', '/api/modules')).modules.filter((m) => names.includes(m.name));
  assert.deepEqual(modules.map((m) => m.name), names);
  for (const { name } of modules) {
    for (const id of [`new-${name}`, `404-${name}`]) {
      const r = await s.call('POST', '/api/icons', { id, use: name, label: 'My: “new” #icon' });
      assert.equal(r.status, 200, `${name}: ${JSON.stringify(r)}`);
      assert.ok(r.change);
      await s.build();
    }
  }
  const { icons } = await s.call('GET', '/api/icons');
  for (const { name } of modules) assert.deepEqual((({ use, state, label, problem }) => [use, state, label, problem])(icons.find((i) => i.id === `new-${name}`)), [name, 'shown', 'My: “new” #icon', undefined]);
  assert.match(await s.read('new-text/content.md'), /^# My/);
});

test('new icon: alone in an empty website, with every module', async (t) => {
  for (const name of await includedModules(modulesDir)) {
    const s = await setup(t, { files: { 'site.yaml': 'title: T\nurl: https://a.example\nlang: de\n' } });
    assert.equal((await s.call('POST', '/api/icons', { id: name, use: name })).status, 200);
    await s.build();
  }
});

test('new icon: values for required settings', async (t) => {
  const s = await setup(t);
  const link = (await s.call('GET', '/api/modules')).modules.find((m) => m.name === 'link');
  assert.equal(link.needs[0].widget, 'link');
  assert.equal(link.window, false);
  const bad = await s.call('POST', '/api/icons', { id: 'l', use: 'link', label: 'L', settings: { url: 'javascript:alert(1)' } });
  assert.deepEqual(paths(bad), ['settings.url']);
  assert.deepEqual(paths(await s.call('POST', '/api/icons', { id: 'l', use: 'link', label: 'L', settings: { nope: 1 } })), ['settings.nope']);
  assert.equal(await s.exists('l'), false);
  assert.equal((await s.call('POST', '/api/icons', { id: 'l', use: 'link', label: 'L', settings: { url: 'https://b.example' } })).status, 200);
  assert.equal(YAML.parse(await s.read('l/config.yaml')).settings.url, 'https://b.example');
  assert.deepEqual(paths(await s.change([{ path: ['start_windows'], value: ['l'] }])), ['start_windows.0']);
  await s.build();
});

test('new icon: all kinds of required settings', async (t) => {
  const modules = await fs.mkdtemp(path.join(os.tmpdir(), 'admin-modules-'));
  t.after(() => fs.rm(modules, { recursive: true, force: true }));
  await fs.mkdir(path.join(modules, 'all'));
  const fields = `{
    a: { type: 'text', required: true }, b: { type: 'number', min: 5, max: 9, required: true }, c: { type: 'bool', required: true },
    d: { type: 'choice', options: ['x', 'y'], required: true }, e: { type: 'link', required: true }, f: { type: 'icon', required: true },
    g: { type: 'image', required: true }, h: { type: 'date', required: true }, i: { type: 'markdown', required: true },
    j: { type: 'list', of: { type: 'text' }, required: true }, k: { type: 'map', fields: { l: { type: 'text', required: true } } } }`;
  await fs.writeFile(path.join(modules, 'all/module.mjs'), `export default { settings: ${fields}, async load(ctx) { if (await ctx.readText('intro.md') === null) ctx.error('no intro.md'); } };`);
  await fs.writeFile(path.join(modules, 'all/view.tsx'), '');
  const s = await setup(t, { modules, files: { 'site.yaml': 'title: T\nurl: https://a.example\ndesktop: []\n' } });
  assert.equal((await s.call('POST', '/api/icons', { id: 'x', use: 'all', label: 'X' })).status, 200);
  await s.build();
});

test('new icon: names that are not possible', async (t) => {
  const s = await setup(t);
  const before = await s.read('site.yaml');
  for (const id of ['', 'A', 'a b', '../x', 'a/b', '_x', '.x', '-x', 'a--b', 'assets', 'media', 'error', 'icons', 'ä', 5, null, undefined, 'x'.repeat(61)]) {
    assert.deepEqual(paths(await s.call('POST', '/api/icons', { id, use: 'text', label: 'X' })), ['id'], String(id));
  }
  for (const use of ['nope', '../modules/text', '__proto__', null, {}]) assert.deepEqual(paths(await s.call('POST', '/api/icons', { id: 'x', use, label: 'X' })), ['use']);
  assert.deepEqual(paths(await s.call('POST', '/api/icons', { id: 'x', use: 'text', label: {} })), ['label']);
  assert.equal((await s.call('POST', '/api/icons', { id: 'about', use: 'text', label: 'X' })).code, 'exists');
  assert.equal(await s.read('site.yaml'), before);
});

test('delete: out of all lists, then into the trash', async (t) => {
  const s = await setup(t, { files: small });
  const r = await s.call('DELETE', '/api/icons/a');
  assert.equal(r.status, 200);
  assert.ok(r.change);
  const site = YAML.parse(await s.read('site.yaml'));
  // dont_click contains answers, not icons.
  assert.deepEqual([site.desktop, site.hidden, site.start_windows, site.dont_click], [['b', 'm'], ['m'], ['b'], ['a', 'b']]);
  assert.match(await s.read('site.yaml'), /- b +# second letter/);
  assert.equal(await s.exists('a'), false);
  assert.ok((await s.store.history()).some((e) => e.path === 'a' && e.kind === 'deleted'));
  await s.build();
  assert.equal((await s.call('DELETE', '/api/icons/m')).status, 200);
  await s.build();
  assert.equal((await s.call('DELETE', '/api/icons/b')).status, 200);
  await s.build();
});

test('delete: only icons', async (t) => {
  const s = await setup(t, { files: { ...small, 'icons/x.png': PNG, 'folder/x.txt': 'x', '_private/blocklist.txt': 'x' } });
  for (const id of ['site.yaml', 'icons', 'folder', '_private', '.changed', 'nope', '__proto__', '%2e%2e', 'a%2Fcontent.md']) {
    const { status } = await s.call('DELETE', `/api/icons/${id}`);
    assert.ok(status === 404 || status === 400, `${id}: ${status}`);
  }
  for (const f of ['site.yaml', 'icons/x.png', 'folder/x.txt', '_private/blocklist.txt', 'a/content.md']) assert.ok(await s.exists(f), f);
  await s.write('a/bg.png', PNG);
  assert.equal((await s.change([{ path: ['background'], value: { type: 'image', image: 'a/bg.png' } }])).status, 200);
  assert.equal((await s.call('DELETE', '/api/icons/a')).code, 'in_use');
  assert.ok(await s.exists('a/content.md'));
});

test('delete: a broken site.yaml stops before anything is removed', async (t) => {
  const s = await setup(t, { files: { ...small, 'site.yaml': 'title: T\n desktop: [a\n' } });
  assert.equal((await s.call('DELETE', '/api/icons/a')).code, 'yaml');
  assert.equal((await s.call('POST', '/api/icons', { id: 'x', use: 'text' })).code, 'yaml');
  assert.ok(await s.exists('a/content.md') && !await s.exists('x'));
});

test('icon and brands for the choice of an icon', async (t) => {
  const s = await setup(t, { files: { ...small, 'icons/x.png': PNG } });
  const icon = async (v) => (await s.call('GET', `/api/icon?value=${encodeURIComponent(v)}`)).icon;
  assert.ok((await icon('github')).path && (await icon('mail')).path);
  assert.deepEqual(await icon('♪'), { text: '♪' });
  assert.deepEqual(await icon('x.png'), { img: '/api/file?path=icons%2Fx.png' });
  for (const v of ['', 'nosuchbrand', 'y.png', '../../../etc/x.png']) assert.equal(await icon(v), null);
  const names = async (q) => (await s.call('GET', `/api/brands?q=${encodeURIComponent(q)}`)).brands.map((b) => b.name);
  assert.equal((await names('GitHub'))[0], 'github');
  assert.equal((await names('C++'))[0], 'cplusplus');
  assert.equal((await names('mail'))[0], 'mail');
  assert.ok((await names('')).includes('mastodon'));
  assert.deepEqual(await names('zzzzzz'), []);
  assert.ok((await names('a')).length <= 48);
});
