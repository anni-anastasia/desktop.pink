import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { watchAndBuild } from './live.mjs';
import { cleanMessage, createStatus } from './status.mjs';

const SHELL = '<html lang="en"><head><!--head--></head><body><!--boot--><!--fallback--></body></html>';
const SITE = 'title: T\nurl: https://example.org\n';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// A running "serve" without nginx. The module "demo" is slow if its text.txt says so.
async function setup(t, { files = {}, code, ...options } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-live-'));
  const put = async (f, text) => {
    await fs.mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await fs.writeFile(path.join(root, f), text);
  };
  for (const [f, text] of Object.entries({
    'configs/site.yaml': SITE,
    'configs/demo/config.yaml': 'label: Demo\n',
    'modules/demo/module.mjs': code ?? `export default { async load(ctx) {
      const text = await ctx.readText('text.txt');
      if (text === 'slow') await new Promise((r) => { setTimeout(r, 600); });
      return { data: text };
    } };`,
    'shell/index.html': SHELL,
    ...files,
  })) await put(f, text);
  const outDir = path.join(root, 'dist');
  const log = [];
  let builds = 0;
  const live = watchAndBuild({
    cfg: { contentDir: path.join(root, 'configs'), modulesDir: path.join(root, 'modules'), shellDir: path.join(root, 'shell') },
    outDir, log: (...a) => log.push(a.join(' ')), reportError: () => {}, reportSuccess: () => {},
    finished: () => { builds++; }, delay: 100, interval: 100, ...options,
  });
  t.after(() => live.close());
  const status = async () => JSON.parse(await fs.readFile(path.join(outDir, 'status.json'), 'utf8').catch(() => '{}'));
  return {
    root, outDir, put, live, status, log,
    builds: () => builds,
    async until(check) {
      for (let i = 0; i < 400; i++) {
        const s = await status();
        if (check(s)) return s;
        await wait(20);
      }
      return assert.fail(`timeout, last status: ${JSON.stringify(await status())}`);
    },
    page: () => fs.readFile(path.join(outDir, 'current/index.html'), 'utf8'),
  };
}
const ended = (change) => (s) => s.change === change && s.state !== 'building' && s.state !== undefined;

test('status: a build without marker, then one build for each change of the panel', async (t) => {
  const s = await setup(t);
  const first = await s.until(ended(null));
  assert.equal(first.state, 'ok');
  assert.match(first.summary, /^1 windows, /);
  assert.deepEqual([first.problems, first.warnings], [[], []]);
  assert.ok(Math.abs(Date.now() - Date.parse(first.time)) < 10_000);

  // chokidar and the marker report the same change
  await wait(300);
  const before = s.builds();
  await s.put('configs/demo/text.txt', 'from the panel');
  await s.put('configs/.changed', 'id-1\n');
  assert.equal((await s.until(ended('id-1'))).state, 'ok');
  assert.match(await s.page(), /from the panel/);
  await wait(600);
  assert.equal(s.builds(), before + 1);

  // The marker alone is enough, if events do not arrive.
  await s.put('configs/.changed', 'id-2');
  await s.until(ended('id-2'));
});

test('status: a change during a build leads to another one with the new id', async (t) => {
  const s = await setup(t, { files: { 'configs/demo/text.txt': 'slow', 'configs/.changed': 'id-1' } });
  await s.until((x) => x.state === 'building' && x.change === 'id-1');
  await wait(100);
  await s.put('configs/demo/text.txt', 'fast');
  await s.put('configs/.changed', 'id-2');
  assert.equal((await s.until(ended('id-2'))).state, 'ok');
  assert.match(await s.page(), /"data":"fast"/);
});

test('status: problems without log prefix, the old result stays while building', async (t) => {
  const s = await setup(t, { files: { 'configs/site.yaml': `${SITE}typo: 1\n` } });
  assert.deepEqual((await s.until(ended(null))).warnings, ['site.yaml: unknown setting "typo" is ignored']);
  await s.put('configs/site.yaml', 'title: T\n');
  await s.put('configs/.changed', 'bad');
  const bad = await s.until(ended('bad'));
  assert.deepEqual([bad.state, bad.problems, bad.summary], ['error', ['site.yaml: "url" is missing'], '']);
  await s.put('configs/site.yaml', SITE);
  await s.put('configs/demo/text.txt', 'slow');
  await s.put('configs/.changed', 'good');
  assert.deepEqual((await s.until((x) => x.change === 'good' && x.state === 'building')).problems, bad.problems);
  assert.deepEqual((await s.until(ended('good'))).problems, []);
});

test('status: unexpected errors have no stack and no folders, and the next build works', async (t) => {
  const s = await setup(t);
  await s.until(ended(null));
  await fs.rename(path.join(s.root, 'shell'), path.join(s.root, 'gone'));
  await s.put('configs/.changed', 'a');
  const bad = await s.until(ended('a'));
  assert.equal(bad.state, 'error');
  assert.match(bad.problems.join(), /^The website could not be built: .*ENOENT/);
  assert.equal(bad.problems.length, 1);
  assert.doesNotMatch(JSON.stringify(bad), / at |live\.mjs/);
  await fs.rename(path.join(s.root, 'gone'), path.join(s.root, 'shell'));
  await s.put('configs/.changed', 'b');
  assert.equal((await s.until(ended('b'))).state, 'ok');
});

test('status: values of secrets are replaced in problems and warnings', async (t) => {
  process.env.LIVE_KEY = 'k y/"123456';
  t.after(() => { delete process.env.LIVE_KEY; });
  const s = await setup(t, {
    code: `export default { secrets: ['LIVE_KEY'], load(ctx) {
      const key = ctx.secret('LIVE_KEY');
      ctx.warn('warned ' + key);
      if (ctx.settings.fail) throw new Error('https://api.example/?k=' + encodeURIComponent(key) + ' ' + JSON.stringify(key));
    }, settings: { fail: { type: 'bool' } } };`,
  });
  const ok = await s.until(ended(null));
  assert.deepEqual(ok.warnings, ['demo: warned [LIVE_KEY]']);
  await s.put('configs/demo/config.yaml', 'settings: { fail: true }\n');
  await s.put('configs/.changed', 'fail');
  const bad = await s.until(ended('fail'));
  assert.equal(bad.state, 'error');
  assert.match(bad.problems[0], /failed: https:\/\/api\.example\/\?k=\[LIVE_KEY\] "\[LIVE_KEY\]"/);
  assert.doesNotMatch(JSON.stringify(bad), /123456/);
});

test('status.json is outside of the folder that nginx serves', async (t) => {
  const s = await setup(t);
  await s.until(ended(null));
  const conf = await fs.readFile(new URL('../nginx.conf', import.meta.url), 'utf8');
  assert.deepEqual([...conf.matchAll(/^\s*(?:root|alias)\s+(.*);/gm)].map((m) => m[1]), ['/dist/current']);
  // "current" is a link to one release, and the file is above both.
  const served = await fs.realpath(path.join(s.outDir, 'current'));
  assert.equal(path.relative(await fs.realpath(s.outDir), served).split(path.sep)[0], 'releases');
  assert.deepEqual((await fs.readdir(s.outDir, { recursive: true })).filter((f) => f.includes('status.json')), ['status.json']);
});

test('status: "building" does not survive the end of the process or a restart', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-status-'));
  const read = async () => JSON.parse(await fs.readFile(path.join(dir, 'status.json'), 'utf8'));
  createStatus(dir).start('x');
  assert.equal((await read()).state, 'building');
  createStatus(dir).interrupt('stopped'); // another process, after a crash
  const { state, change, problems } = await read();
  assert.deepEqual([state, change, problems], ['error', 'x', ['stopped']]);
  createStatus(dir).interrupt('again'); // nothing is running
  assert.deepEqual((await read()).problems, ['stopped']);

  await fs.writeFile(path.join(dir, 'status.json'), '{ damaged');
  createStatus(dir).start(null);
  assert.deepEqual((await read()).problems, []);

  const s = await setup(t, { files: { 'dist/status.json': '{"state":"building","change":"old","problems":[]}' } });
  assert.equal((await s.until(ended(null))).state, 'ok');
});

test('cleanMessage: longest value first, "$&" is no pattern', () => {
  const secrets = new Map([['A', 'abc'], ['B', 'abcdef']]);
  assert.equal(cleanMessage('abcdef abc /x/y.md', secrets, ['/x']), '[B] [A] y.md');
  assert.equal(cleanMessage('v', new Map([['$&', 'v']])), '[$&]');
});
