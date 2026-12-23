import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTo, publish } from './build.mjs';
import { importModule, listModules } from './modules.mjs';

const REAL = fileURLToPath(new URL('../modules', import.meta.url));
const SHELL = '<html lang="en"><head><!--head--></head><body><!--boot--><!--fallback--></body></html>';

// A website with one module "demo", described by the text of its module.mjs.
async function setup(code, files = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-modules-'));
  const put = async (f, text) => {
    await fs.mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await fs.writeFile(path.join(root, f), text);
  };
  for (const [f, text] of Object.entries({
    'configs/site.yaml': 'title: T\nurl: https://example.org\n',
    'configs/demo/config.yaml': 'label: Demo\n',
    'modules/demo/module.mjs': `export default ${code};`,
    'shell/index.html': SHELL,
    ...files,
  })) await put(f, text);
  const dist = path.join(root, 'dist');
  const cfg = { contentDir: path.join(root, 'configs'), modulesDir: path.join(root, 'modules'), shellDir: path.join(root, 'shell') };
  return {
    root, dist, cfg, put,
    run: () => publish(cfg, dist),
    boot: async () => JSON.parse((await fs.readFile(path.join(dist, 'current/index.html'), 'utf8')).match(/id="boot">(.*?)<\/script>/s)[1]),
  };
}

let server, api;
let answer = { status: 200, body: { n: 1 } };
before(async () => {
  server = http.createServer((_, res) => { res.statusCode = answer.status; res.end(JSON.stringify(answer.body)); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  api = `http://127.0.0.1:${server.address().port}/data`;
});
after(() => server.close());

test('every module in modules/ can be loaded and has a label in both languages', async () => {
  for (const name of await listModules(REAL)) {
    const m = await importModule(REAL, name);
    assert.ok(m.strings?.en?.label && m.strings?.de?.label, name);
    assert.deepEqual(Object.keys(m.strings.de).sort(), Object.keys(m.strings.en).sort(), name);
  }
});

test('settings: defaults, checks and private values', async () => {
  const s = await setup(`{ settings: {
    speed: { type: 'number', default: 5, min: 1, max: 10 },
    mode: { type: 'choice', options: ['a', 'b'], default: 'a' },
    list: { type: 'list', of: { type: 'map', fields: { name: { type: 'text', required: true } } } },
    group: { type: 'map', fields: { on: { type: 'bool', default: true } } },
    hush: { type: 'text', private: true },
  } }`, { 'configs/demo/config.yaml': 'settings:\n  hush: tell-nobody\n' });
  await s.run();
  const boot = await s.boot();
  assert.deepEqual(boot.site.apps[0].settings, { speed: 5, mode: 'a', list: [], group: { on: true } });
  assert.doesNotMatch(JSON.stringify(boot), /tell-nobody/);
  await s.put('configs/demo/config.yaml', 'settings:\n  speed: 11\n  mode: c\n  list: [{}]\n  typo: 1\n');
  await assert.rejects(s.run(), (e) => {
    for (const part of ['speed: must be a number from 1 to 10', '"c" is unknown', 'list: #1: "name" is missing']) assert.ok(e.message.includes(part), part);
    return true;
  });
});

test('use: several icons share one module, unknown modules are reported', async () => {
  const s = await setup("{ load: (ctx) => ({ data: ctx.id }) }", { 'configs/other/config.yaml': 'use: demo\n' });
  await s.run();
  assert.deepEqual((await s.boot()).site.apps.map((a) => [a.id, a.module, a.data]), [['demo', 'demo', 'demo'], ['other', 'demo', 'other']]);
  await s.put('configs/other/config.yaml', 'use: nope\n');
  await assert.rejects(s.run(), /no module "nope" \(possible: demo\)/);
});

test('a module that fails is named', async () => {
  const s = await setup("{ load() { throw new Error('boom'); } }");
  await assert.rejects(s.run(), /demo: the module "demo" failed: boom/);
});

test('a syntax error names file and line, also in a helper', async () => {
  const s = await setup("{ load: () => ({ data: x }) }; import { x } from './helper.mjs'", { 'modules/demo/helper.mjs': 'export const x = 1;\nexport const y = = 2;\n' });
  await assert.rejects(s.run(), /demo.*helper\.mjs, line 2: /);
});

test('secrets: publishing stops if a key would be public', async () => {
  process.env.DEMO_KEY = 'k-"123456';
  const s = await setup("{ secrets: ['DEMO_KEY'], load: (ctx) => ({ data: ctx.secret('DEMO_KEY').length }) }");
  await s.run();
  await s.put('modules/demo/module.mjs', '');
  const leak = await setup("{ secrets: ['DEMO_KEY'], load: (ctx) => ({ data: ctx.secret('DEMO_KEY') }) }");
  await assert.rejects(leak.run(), (e) => /DEMO_KEY would be public/.test(e.message) && !e.message.includes('123456'));
  const undeclared = await setup("{ load: (ctx) => ({ data: ctx.secret('DEMO_KEY') }) }");
  await assert.rejects(undeclared.run(), /not listed under "secrets"/);
});

test('fetch: the last good answer survives a failure', async () => {
  const s = await setup(`{ refresh: 15, load: async (ctx) => ({ data: await ctx.fetch('${api}?key=abc', { minutes: 0 }) }) }`);
  assert.equal((await s.run()).refresh, 15);
  answer = { status: 500, body: {} };
  const r = await s.run();
  assert.match(r.warnings.join(), /did not answer \(HTTP 500\), using the last answer/);
  assert.doesNotMatch(r.warnings.join(), /key=abc/);
  assert.deepEqual((await s.boot()).site.apps[0].data, { n: 1 });
  await fs.rm(path.join(s.dist, 'cache'), { recursive: true });
  await s.run();
  assert.equal((await s.boot()).site.apps[0].data, null);
});

test('connect: hosts are collected, wrong ones are refused', async () => {
  const s = await setup("{ connect: ['https://api.example.org'] }");
  assert.deepEqual((await s.run()).connect, ['https://api.example.org']);
  for (const host of ['*', 'http://a.example', 'https://a.example; script-src *', 'https://a.example/x']) {
    const bad = await setup(`{ connect: ['${host}'] }`);
    await assert.rejects(bad.run(), /connect/);
  }
});

test('media: releases share one copy, removed files leave the cache, hidden files stay private', async () => {
  const s = await setup(`{ async load(ctx) {
    for (const f of await ctx.listFiles('files', { types: /\\.mp3$/ })) ctx.publish(f.file, 'files/' + f.rel);
  } }`.replaceAll('\\\\', '\\'), { 'configs/demo/files/a b/ü.mp3': 'song', 'configs/demo/files/_x.mp3': 'x', 'configs/demo/files/x.exe': 'x' });
  const r = await s.run();
  assert.equal(r.media, 1);
  assert.match(r.warnings.join(), /x\.exe/);
  await s.run();
  const file = path.join(s.dist, 'current/demo/files/a b/ü.mp3');
  assert.equal((await fs.stat(file)).nlink, 3); // cache and two releases
  assert.equal((await fs.readdir(path.join(s.dist, 'cache'))).length, 1);
  await fs.rm(path.join(s.root, 'configs/demo/files/a b'), { recursive: true });
  await s.run();
  assert.equal((await fs.readdir(path.join(s.dist, 'cache'))).length, 0);
  const out = path.join(s.root, 'out');
  await s.put('configs/demo/files/b.mp3', 'song');
  await buildTo(s.cfg, out);
  assert.equal(await fs.readFile(path.join(out, 'demo/files/b.mp3'), 'utf8'), 'song');
});

test('files outside of the config folder are not reachable', async () => {
  const s = await setup("{ async load(ctx) { return { data: [await ctx.readText('../site.yaml'), await ctx.readText('_private/x.md'), (await ctx.listFiles('..')).length] }; } }",
    { 'configs/demo/_private/x.md': 'x' });
  await s.run();
  assert.deepEqual((await s.boot()).site.apps[0].data, [null, null, 0]);
});
