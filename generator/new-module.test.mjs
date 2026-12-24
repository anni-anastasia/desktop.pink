import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTo } from './build.mjs';

const script = fileURLToPath(new URL('../scripts/new-module.mjs', import.meta.url));
const SITE = `title:   T      # my title
url: https://example.org

# Order of the icons
desktop:
  - about     # first

# The end
theme: pink
`;

async function setup(site = SITE) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-new-'));
  for (const [file, text] of Object.entries({
    'configs/site.yaml': site,
    'configs/about/config.yaml': 'label: About\n',
    'modules/about/module.mjs': 'export default {};\n',
    'shell/index.html': '<html lang="en"><head><!--head--></head><body><!--boot--><!--fallback--></body></html>',
  })) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
  return {
    root,
    run: (...args) => spawnSync(process.execPath, [script, ...args, '--root', root], { encoding: 'utf8' }),
    read: (f) => fs.readFile(path.join(root, f), 'utf8'),
    build: () => buildTo({
      contentDir: path.join(root, 'configs'), modulesDir: path.join(root, 'modules'), shellDir: path.join(root, 'shell'), cacheDir: path.join(root, 'cache'),
    }, path.join(root, 'out')),
  };
}

for (const [kind, ...args] of [['simple'], ['api', '--api'], ['game', '--game']]) {
  test(`creates a module that builds: ${kind}`, async () => {
    const { root, run, read, build } = await setup();
    const r = run('my-thing', ...args);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual((await fs.readdir(path.join(root, 'modules/my-thing'))).sort(), ['admin.mjs', 'module.mjs', 'style.css', 'view.tsx']);
    for (const f of ['modules/my-thing/module.mjs', 'modules/my-thing/admin.mjs', 'modules/my-thing/view.tsx', 'modules/my-thing/style.css', 'configs/my-thing/config.yaml']) {
      assert.doesNotMatch(await read(f), /__[A-Z]+__/);
    }
    const { warnings, connect } = await build();
    assert.deepEqual(warnings, []);
    assert.equal(connect.length, kind === 'api' ? 1 : 0);
    assert.match(await read('out/my-thing/index.html'), /<title>My Thing – T</);
  });
}

test('adds the name to site.yaml and keeps everything else', async () => {
  const cases = [
    [SITE, SITE.replace('# first\n', '# first\n  - snake\n')],
    [SITE.replaceAll('\n', '\r\n'), SITE.replace('# first\n', '# first\n  - snake\n').replaceAll('\n', '\r\n')],
    ['title: T\ndesktop: [about, blog] # x\n', 'title: T\ndesktop: [about, blog, snake] # x\n'],
    ['title: T\ndesktop: [] # x\n', 'title: T\ndesktop: [snake] # x\n'],
    ['title: T\ndesktop:\n- about', 'title: T\ndesktop:\n- about\n- snake'],
    ['title: T # no list\n', 'title: T # no list\n'],
  ];
  for (const [before, after] of cases) {
    const { run, read } = await setup(before);
    assert.equal(run('snake').status, 0);
    assert.equal(await read('configs/site.yaml'), after);
  }
});

test('names that look like numbers stay text', async () => {
  const { run, read, build } = await setup();
  assert.equal(run('404').status, 0);
  assert.match(await read('configs/site.yaml'), /- '404'\n/);
  await build();
});

test('a broken site.yaml is not touched', async () => {
  const { run, read } = await setup('desktop: [about\n');
  const r = run('snake');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /add "snake" to "desktop:"/);
  assert.equal(await read('configs/site.yaml'), 'desktop: [about\n');
});

test('never overwrites a module or its settings', async () => {
  const { root, run, read } = await setup();
  run('snake');
  await fs.writeFile(path.join(root, 'modules/snake/view.tsx'), 'mine');
  const site = await read('configs/site.yaml');
  const again = run('snake');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);
  assert.equal(await read('modules/snake/view.tsx'), 'mine');
  assert.equal(await read('configs/site.yaml'), site);
  await fs.rm(path.join(root, 'modules/snake'), { recursive: true });
  assert.equal(run('snake').status, 1);
});

test('refuses invalid names and options', async () => {
  const { root, run } = await setup();
  for (const args of [[], ['Snake'], ['a--b'], ['-a'], ['../x'], ['a/b'], ['ä'], ['media'], ['icons'], ['a', 'b'], ['a', '--api', '--game'], ['a', '--nope']]) {
    const r = run(...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.ok(r.stderr.trim());
    assert.doesNotMatch(r.stderr, /at .*\.mjs/);
  }
  assert.deepEqual(await fs.readdir(path.join(root, 'modules')), ['about']);
});
