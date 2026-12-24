import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { includedModules } from '../../test/modules.mjs';
import { ApiError } from '../errors.mjs';
import { describeIcon } from '../modules/describe.mjs';
import { historyPolicy, policy } from '../policy.mjs';
import { createStore } from '../store.mjs';
import createFiles from './files.mjs';
import createRoutes from './modules.mjs';

const app = fileURLToPath(new URL('../../../', import.meta.url));

// A copy of configs/ and an own folder with modules. call() answers like the API, without HTTP.
async function setup(t, { modules = {}, configs = {} } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'admin-modules-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const config = { contentDir: path.join(root, 'configs'), dataDir: path.join(root, 'data'), modulesDir: path.join(root, 'modules'), maxUpload: 1e6 };
  const write = async (rel, text) => {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), text);
  };
  await write('configs/site.yaml', 'title: T\nurl: https://example.org\n');
  await fs.mkdir(config.modulesDir);
  for (const [rel, text] of Object.entries(modules)) await write(`modules/${rel}`, text);
  for (const [rel, text] of Object.entries(configs)) await write(`configs/${rel}`, text);
  const store = createStore(config);
  await store.init();
  const deps = { config, store, log() {} };
  const routes = [...createRoutes(deps), ...createFiles(deps)];
  const call = async (method, url, body, lang = 'en') => {
    const { pathname, searchParams: query } = new URL(url, 'http://x');
    for (const r of routes) {
      const m = r.method === method && new RegExp(`^${r.path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`).exec(pathname);
      if (!m) continue;
      try {
        return await r.handler({ params: m.groups ?? {}, query, body, lang });
      } catch (e) {
        if (e instanceof ApiError) return { status: e.status, code: e.code, ...e.details };
        throw e;
      }
    }
    throw new Error(`no route ${method} ${url}`);
  };
  return { root, config, store, deps, call, write };
}
const allFields = (page) => page.sections.flatMap((s) => s.fields);

test('a new module appears with settings, files and documents, without any change to the panel', async (t) => {
  const { call, deps, store } = await setup(t, {
    modules: {
      'mixtape/module.mjs': `export default {
        strings: { en: { label: 'Mixtape', side: 'Side' }, de: { label: 'Mixtape', side: 'Seite' } },
        settings: {
          tape_length: { type: 'number', min: 30, max: 120, default: 60, label: { en: 'Length', de: 'Länge' } },
          color: { type: 'text', default: '#ff00e1' },
          hiss: { type: 'map', fields: { on: { type: 'bool' }, level: { type: 'number', min: 0, max: 1, default: 0.2 } } },
          songs: { type: 'list', of: { type: 'map', fields: { name: { type: 'text', required: true }, file: { type: 'text' } } } },
          later: { type: 'text' },
        },
        load() { throw new Error('the panel must never call this'); },
      };`,
      'mixtape/view.tsx': '',
      'mixtape/admin.mjs': `export default async ({ settings, listFiles, lang }) => ({
        description: { en: 'Tapes', de: 'Kassetten' },
        sections: [{ title: { en: 'Tape', de: 'Band' }, fields: {
          color: { widget: 'color' }, tape_length: { widget: 'slider', unit: 'min' },
          'hiss.on': {}, 'hiss.level': { show: settings.hiss.on },
          songs: { help: (await listFiles('tracks')).map((f) => f.rel).join() },
          'songs.*.file': { widget: 'file', folder: 'tracks' },
        } }],
        files: [{ folder: 'tracks', title: { en: 'Tracks', de: 'Stücke' }, accept: ['.MP3'] }],
        documents: [{ folder: 'notes', header: { title: { type: 'text', required: true }, mood: { type: 'choice', options: ['good', 'bad'] } } }],
      });`,
    },
    configs: { 'mixtape/config.yaml': '# my tape\nsettings:\n  tape_length: 90   # minutes\n', 'mixtape/tracks/a/b.mp3': 'x', 'mixtape/notes/one.md': '---\ntitle: One\n---\nx' },
  });
  const { page, version, label, frame, problems } = await call('GET', '/api/icons/mixtape', undefined, 'de');
  assert.equal(page.notice, undefined);
  assert.equal(label, 'Mixtape');
  assert.deepEqual(problems, []);
  assert.equal(page.description, 'Kassetten');
  assert.deepEqual(page.sections.map((s) => [s.title, s.fields.map((f) => f.path.join('.'))]), [
    ['Band', ['color', 'tape_length', 'hiss.on', 'hiss.level', 'songs']], ['Weitere', ['later']],
  ]);
  const [color, length, , level, songs] = allFields(page);
  assert.equal(color.widget, 'color');
  assert.deepEqual([length.label, length.widget, length.min, length.max, length.default, length.unit], ['Länge', 'slider', 30, 120, 60, 'min']);
  assert.equal(level.show, false);
  assert.equal(songs.help, 'a/b.mp3');
  assert.deepEqual(songs.of.fields.map((f) => [f.label, f.widget, f.required, f.folder]), [['Name', 'input', true, undefined], ['File', 'file', false, 'tracks']]);
  assert.deepEqual(page.files, [{ folder: 'tracks', title: 'Stücke', accept: ['.mp3'], folders: true, view: 'list' }]);
  assert.deepEqual(page.documents[0].header.map((f) => [f.path[0], f.type, f.widget]), [['title', 'text', 'input'], ['mood', 'choice', 'radio']]);
  assert.deepEqual(frame.more[1].fields.map((f) => [f.path, f.label, f.placeholder]), [[['strings', 'side'], 'Seite', 'Side']]);

  // Values that are not saved yet
  const next = await call('POST', '/api/icons/mixtape/page', { values: { hiss: { on: true } } });
  assert.equal(allFields(next.page)[3].show, true);
  assert.equal(next.page.sections.at(-1).title, 'More');

  // Saving, with the comments in the file
  const saved = await call('PUT', '/api/icons/mixtape', { version, changes: [{ path: ['settings', 'tape_length'], value: 45 }, { path: ['settings', 'songs'], value: [{ name: 'A' }] }] });
  assert.equal(saved.values.settings.tape_length, 45);
  assert.ok(saved.change);
  assert.match((await store.readText('mixtape/config.yaml')).text, /^# my tape\nsettings:\n {2}tape_length: 45 {3}# minutes\n/);

  // Files
  assert.deepEqual(await policy(deps, 'mixtape/tracks/new.mp3'), { accept: null, write: true });
  assert.equal((await policy(deps, 'mixtape/tracks')).write, false);
  assert.ok((await policy(deps, 'mixtape/notes/one/x.png')).accept.includes('.md'));
  assert.equal(await policy(deps, 'mixtape/files/x.mp3'), null);
  assert.equal(await policy(deps, 'mixtape/config.yaml'), null);
  assert.deepEqual((await call('GET', '/api/files?path=mixtape/tracks/a')).entries.map((e) => e.name), ['b.mp3']);
});

test('every module of this project has a page without a notice, in both languages', async (t) => {
  const { config, store, call } = await setup(t);
  await fs.cp(path.join(app, 'admin/test/configs'), config.contentDir, { recursive: true, force: true });
  config.modulesDir = path.join(app, 'modules');
  const names = await includedModules(config.modulesDir);
  for (const name of names) if (!(await store.list(name)).length) await store.writeText(`${name}/config.yaml`, `label: ${name}\n`, { version: null });
  for (const id of [...names, 'about', 'now']) {
    for (const lang of ['en', 'de']) {
      const { page, problems } = await call('GET', `/api/icons/${id}`, undefined, lang);
      assert.equal(page.notice, undefined, id);
      assert.ok(page.description, id);
      assert.ok(!page.sections.some((s) => /^(More|Weitere)$/.test(s.title)), `${id}: a setting is missing in admin.mjs`);
      if (id !== 'link' && id !== 'text') assert.deepEqual(problems, [], id);
    }
  }
});

test('mistakes in a module never break the page', async (t) => {
  const settings = "export default { settings: { speed: { type: 'number', min: 1, max: 9, default: 5 } } };";
  const bad = {
    unknown: 'export default { sections: [{ fields: { sped: {} } }], files: [{ folder: "files" }] };',
    throws: 'export default ({ settings }) => settings.a.b;',
    endless: 'export default () => { while (true); };',
    waits: 'export default () => new Promise(() => {});',
    exits: 'export default () => process.exit(1);',
    syntax: 'export default {\n  sections: [\n};',
    imports: 'import "./nothing.mjs"; export default {};',
    shape: 'export default { sections: { a: 1 } };',
    text: 'export default () => "hello";',
    outside: 'export default { files: [{ folder: "../about" }] };',
    private: 'export default { files: [{ folder: "a/_private" }], texts: [{ file: "config.yaml" }] };',
    widget: 'export default { sections: [{ fields: { speed: { widget: "color" } } }] };',
  };
  const { root, call, deps } = await setup(t, {
    modules: Object.fromEntries(Object.entries(bad).flatMap(([name, text]) => [[`${name}/module.mjs`, settings], [`${name}/admin.mjs`, text]])),
    configs: Object.fromEntries([...Object.keys(bad), 'about'].map((name) => [`${name}/config.yaml`, 'settings:\n  speed: 3\n'])),
  });
  await Promise.all(Object.keys(bad).map(async (id) => {
    const { page, version } = await call('GET', `/api/icons/${id}`, undefined, 'de');
    assert.match(page.notice, new RegExp(`^modules/${id}/admin.mjs hat einen Fehler`), id);
    assert.ok(!page.notice.includes(root) && !page.notice.includes(os.tmpdir()), page.notice);
    assert.deepEqual(allFields(page).map((f) => f.label), ['Speed'], id);
    assert.equal((await call('PUT', `/api/icons/${id}`, { version, changes: [{ path: ['settings', 'speed'], value: 4 }] })).values.settings.speed, 4);
  }));
  assert.equal((await call('GET', '/api/icons/unknown')).page.files.length, 1, 'the other parts still count');
  assert.match((await call('GET', '/api/icons/syntax')).page.notice, /admin\.mjs, line 3/);
  assert.equal(await policy(deps, 'outside/../about/x.png'), null);
  // The next request does not wait for the endless loop again.
  const start = Date.now();
  await call('GET', '/api/icons/endless');
  assert.ok(Date.now() - start < 1000);
});

test('missing and broken modules, and icons that do not exist', async (t) => {
  const { root, call } = await setup(t, {
    modules: { 'good/module.mjs': 'export default {};', 'broken/module.mjs': 'export default {\n  a b\n};', 'empty/module.mjs': 'export const x = 1;' },
    configs: { 'lost/config.yaml': 'use: gone\nsettings:\n  a: 1\n', 'lost/content.md': 'x', 'broken/config.yaml': 'label: B\n', 'empty/config.yaml': '{}', 'good/x.txt': 'x', 'folder/x.txt': 'x' },
  });
  const lost = await call('GET', '/api/icons/lost');
  assert.match(lost.page.notice, /no module "gone"/);
  assert.deepEqual(lost.page.texts.map((x) => x.file), ['content.md']);
  assert.deepEqual(lost.frame.main[0].fields[0].options.map((o) => o.value), ['broken', 'empty', 'good']);
  const put = (id, version, ...changes) => call('PUT', `/api/icons/${id}`, { version, changes });
  assert.deepEqual((await put('lost', lost.version, { path: ['settings', 'a'], value: 2 })).problems.map((p) => p.path), [['settings']]);
  const named = await put('lost', lost.version, { path: ['label'], value: 'Lost' });
  assert.equal(named.values.label, 'Lost');
  assert.deepEqual((await put('lost', named.version, { path: ['use'], value: 'nope' })).problems.map((p) => p.path), [['use']]);
  assert.equal((await put('lost', named.version, { path: ['use'], value: 'good' })).page.notice, undefined);

  const broken = (await call('GET', '/api/icons/broken')).page.notice;
  assert.match(broken, /module\.mjs, line 2/);
  assert.ok(!broken.includes(root));
  assert.match((await call('GET', '/api/icons/empty')).page.notice, /export default/);

  // Without config.yaml, but with a module of this name
  const good = await call('GET', '/api/icons/good');
  assert.equal(good.version, null);
  assert.equal((await put('good', null, { path: ['label'], value: 'G' })).values.label, 'G');
  for (const id of ['nothing', 'folder', 'icons', '.x', '_private', 'A', '__proto__']) {
    assert.equal((await call('GET', `/api/icons/${encodeURIComponent(id)}`)).status, 404, id);
    assert.equal((await put(encodeURIComponent(id), null, { path: ['label'], value: 'x' })).status, 404, id);
  }
});

test('changed files of a module count without a restart', async (t) => {
  const { call, write } = await setup(t, {
    modules: { 'm/module.mjs': "import { d } from './d.mjs'; export default { settings: { a: { type: 'number', default: d } } };", 'm/d.mjs': 'export const d = 1;' },
    configs: { 'm/config.yaml': 'label: M\n' },
  });
  const first = async () => allFields((await call('GET', '/api/icons/m')).page)[0];
  assert.equal((await first()).default, 1);
  await write('modules/m/d.mjs', 'export const d = 22;');
  assert.equal((await first()).default, 22);
  await write('modules/m/admin.mjs', 'export default { sections: [{ fields: { a: { label: "New" } } }] };');
  assert.equal((await first()).label, 'New');
});

test('PUT: rules of the generator, old mistakes, allowed keys', async (t) => {
  const { call, store } = await setup(t, {
    modules: {
      'm/module.mjs': `export default { settings: {
        n: { type: 'number', min: 1, max: 5 }, on: { type: 'bool' }, url: { type: 'link' }, day: { type: 'date' }, pick: { type: 'choice', options: ['a', 'b'] },
        pic: { type: 'image' }, words: { type: 'list', of: { type: 'text' } }, md: { type: 'markdown' },
        deep: { type: 'map', fields: { name: { type: 'text' } } },
        items: { type: 'list', of: { type: 'map', fields: { name: { type: 'text', required: true }, url: { type: 'link' } } } },
      } };`,
    },
    configs: { 'm/config.yaml': 'old: 1\nlabel: M\nsettings:\n  n: 99\n  items:\n    - url: https://a.example\n    - name: B\n', 'm/cat.png': 'x' },
  });
  const now = () => call('GET', '/api/icons/m');
  const put = async (changes, version) => call('PUT', '/api/icons/m', { changes, version: version ?? (await now()).version });
  assert.deepEqual((await now()).problems.map((p) => p.path), [['settings', 'n'], ['settings', 'items', 0, 'name']]);

  for (const [at, value] of [
    [['settings', 'n'], 0], [['settings', 'n'], '3'], [['settings', 'on'], 'yes'], [['settings', 'url'], 'javascript:alert(1)'], [['settings', 'day'], '2026-02-30'],
    [['settings', 'pick'], 'c'], [['settings', 'pic'], 'dog.png'], [['settings', 'pic'], '../site.yaml'], [['settings', 'words', 0], { a: 1 }], [['settings', 'md'], [1]],
    [['settings', 'deep', 'name'], [1]], [['settings', 'items', 1, 'url'], 'x'], [['settings', 'items', 1, 'name'], null],
    [['enabled'], 'no'], [['window', 'width'], 10], [['window', 'title'], [1]], [['label'], { a: 1 }], [['strings', 'x'], [1]], [['use'], '../m'],
  ]) {
    const r = await put([{ path: at, value }]);
    assert.equal(r.code, 'invalid', JSON.stringify([at, value]));
    assert.deepEqual(r.problems.map((p) => p.path), [at]);
    assert.ok(r.problems[0].message && !/^[: ]|undefined/.test(r.problems[0].message), r.problems[0].message);
  }
  for (const at of [['settings'], ['settings', 'deep'], ['settings', 'items'], ['settings', 'words'], ['window'], ['strings']]) {
    assert.ok((await put([{ path: at, value: 'x' }])).problems.some((p) => p.path.join() === at.join()), at.join());
  }

  // The old mistakes do not lock the other fields, not even when the list changes around them.
  const saved = await put([
    { path: ['settings', 'on'], value: true }, { path: ['settings', 'pic'], value: 'cat.png' },
    { path: ['settings', 'items'], value: [{ name: 'A' }, { name: 'B' }, { url: 'https://a.example' }] }, { path: ['old'], value: null },
  ]);
  assert.deepEqual(saved.problems.map((p) => p.path), [['settings', 'n'], ['settings', 'items', 2, 'name']]);
  assert.ok(!('old' in saved.values));
  assert.deepEqual((await put([{ path: ['settings', 'n'], value: 98 }])).problems.map((p) => p.path), [['settings', 'n']], 'another wrong value is a new mistake');
  assert.deepEqual((await put([{ path: ['settings', 'n'], value: 2 }, { path: ['settings', 'items', 2, 'name'], value: 'C' }])).problems, []);

  for (const at of [['other'], ['__proto__', 'x'], ['settings', '__proto__', 'x'], ['settings', 'constructor'], [], 'label', undefined]) {
    assert.equal((await put([{ path: at, value: 'x' }])).status, 400, JSON.stringify(at));
  }
  assert.equal({}.x, undefined);
  for (const changes of [undefined, {}, [null]]) assert.equal((await put(changes)).status, 400);
  assert.equal((await put([{ path: ['label'], value: 'x' }], 'old')).code, 'conflict');
  assert.equal((await call('PUT', '/api/icons/m', { changes: [] })).status, 400);
  assert.equal((await call('POST', '/api/icons/m/page', { values: [] })).status, 400);
  assert.equal((await store.readYaml('m/config.yaml')).values.label, 'M');
});

test('policy: texts, pictures, folders of fields, and nothing outside', async (t) => {
  const { deps } = await setup(t, {
    modules: {
      'a/module.mjs': "export default { settings: { pic: { type: 'image' }, song: { type: 'text' }, face: { type: 'image' } } };",
      'a/admin.mjs': "export default { sections: [{ fields: { song: { widget: 'file', folder: 'songs/best' }, face: { folder: 'faces' } } }], texts: [{ file: 'faces/About.md' }] };",
      'plain/module.mjs': 'export default {};',
      'none/module.mjs': 'export default {};', 'none/admin.mjs': 'export default {};',
      'root/module.mjs': 'export default {};', 'root/admin.mjs': "export default { files: [{ folder: '', accept: ['.png', '.md', '.yaml', '.pdf'] }] };",
    },
    configs: {
      'a/config.yaml': 'label: A\n', 'plain/config.yaml': 'label: P\n', 'plain/stuff/x.bin': 'x', 'none/config.yaml': 'label: N\n', 'none/stuff/x.bin': 'x', 'root/config.yaml': 'label: R\n',
    },
  });
  const can = async (rel) => (await policy(deps, rel))?.write ?? null;
  for (const rel of ['a/x.png', 'a/songs/best/x.mp3', 'a/faces/x.png', 'plain/stuff/y', 'root/x.pdf', 'icons/x.png', 'x.png']) assert.equal(await can(rel), true, rel);
  for (const rel of ['', 'a', 'icons', 'a/faces', 'a/songs/best', 'plain/stuff']) assert.equal(await can(rel), false, rel);
  for (const rel of [
    'a/config.yaml', 'a/Config.YAML', 'site.yaml', 'a/faces/about.md', 'a/songs/x.mp3', 'a/_private/x.png', 'a/faces/.x.png', 'none/stuff/x.bin', 'none/x.png',
    'root/x.md', 'root/x.yaml', 'root/dir/x.png', 'nothing/x.png', 'error/x.png', 'assets/x.png', 'A/x.png',
  ]) assert.equal(await can(rel), null, rel);
  assert.deepEqual((await policy(deps, 'a/faces/x.exe')).accept.includes('.exe'), false);

  for (const rel of ['gone', 'gone/config.yaml', 'gone/content.md', 'gone/any/deep/file.bin', 'gone/x.pdf', 'site.yaml', 'icons/x.png']) assert.equal(historyPolicy(rel), true, rel);
  for (const rel of ['gone/_private/x', '_private/blocklist.txt', '.changed', 'gone/secret.key', 'error/x.png', 'notes.txt', 'a/.x']) assert.equal(historyPolicy(rel), false, rel);
});

test('describeIcon keeps its shape for others', async (t) => {
  const { deps } = await setup(t, { modules: { 'm/module.mjs': "export default { settings: { a: { type: 'bool' } } };" }, configs: { 'm/config.yaml': 'label: M\n' } });
  const result = await describeIcon(deps, 'm', { lang: 'de', values: { a: true } });
  assert.deepEqual(Object.keys(result), ['use', 'version', 'values', 'page']);
  assert.deepEqual(result.values, { label: 'M' });
  assert.deepEqual(Object.keys(result.page), ['sections', 'files', 'documents', 'texts', 'custom']);
  await assert.rejects(describeIcon(deps, 'nope'), (e) => e.status === 404);
});
