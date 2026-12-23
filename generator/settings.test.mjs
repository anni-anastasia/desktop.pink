import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildTo } from './build.mjs';
import { BACKGROUND_LIMITS, findImage, resolveIcon } from './content.mjs';

const CODE = `export default { settings: {
  text: { type: 'markdown', label: { en: 'HUSH label', de: 'HUSH' }, help: 'HUSH help' },
  hint: { type: 'markdown', default: '**hi**' },
  none: { type: 'markdown' },
  label: { type: 'text', default: 'kept', label: 'HUSH' },
  items: { type: 'list', help: 'HUSH', of: { type: 'map', label: 'HUSH', fields: {
    body: { type: 'markdown', help: { en: 'HUSH' } }, secret: { type: 'markdown', private: true, label: 'HUSH' },
  } } },
  group: { type: 'map', label: 'HUSH', fields: { on: { type: 'bool', help: 'HUSH' } } },
}, load: (ctx) => ({ data: ctx.settings.text }) };`;

async function build(config, site = 'title: T\nurl: https://example.org/me\n') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-settings-'));
  for (const [f, text] of Object.entries({
    'configs/site.yaml': site, 'configs/demo/config.yaml': config, 'modules/demo/module.mjs': CODE,
    'shell/index.html': '<html lang="en"><head><!--head--></head><body><!--boot--><!--fallback--></body></html>',
  })) {
    await fs.mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await fs.writeFile(path.join(root, f), text);
  }
  const out = path.join(root, 'out');
  await buildTo({ contentDir: path.join(root, 'configs'), modulesDir: path.join(root, 'modules'), shellDir: path.join(root, 'shell'), cacheDir: path.join(root, 'cache') }, out);
  let all = '';
  for (const e of await fs.readdir(out, { withFileTypes: true, recursive: true })) if (e.isFile()) all += await fs.readFile(path.join(e.parentPath, e.name), 'utf8');
  const html = await fs.readFile(path.join(out, 'index.html'), 'utf8');
  return { all, app: JSON.parse(html.match(/id="boot">(.*?)<\/script>/s)[1]).site.apps[0] };
}

test('markdown: clean HTML, images in the folder of the icon, also in lists and defaults', async () => {
  const { app } = await build(`settings:
  text: "# Hi\\n\\n![a](pic.png) ![b](/x.png)<script>alert(1)</script>"
  items: [{ body: "*x* <b onclick='y'>z</b>", secret: tell-nobody }]
`);
  const { settings } = app;
  assert.match(settings.text, /<h1>Hi<\/h1>/);
  assert.match(settings.text, /src="\/me\/demo\/pic\.png"/);
  assert.match(settings.text, /src="\/me\/x\.png"/);
  assert.doesNotMatch(settings.text, /script|alert/);
  assert.equal(app.data, settings.text); // load() gets the same
  assert.equal(settings.hint.trim(), '<p><strong>hi</strong></p>');
  assert.equal(settings.none, null);
  assert.equal(settings.items[0].body.trim(), '<p><em>x</em> <b>z</b></p>');
  await assert.rejects(build('settings:\n  text: [a]\n'), /settings: text: must be a text/);
});

test('label and help of settings never reach the website, a setting named "label" does', async () => {
  const { all, app } = await build('settings:\n  items: [{ body: x, secret: tell-nobody }]\n');
  assert.doesNotMatch(all, /HUSH|tell-nobody/);
  assert.equal(app.settings.label, 'kept');
  assert.deepEqual(Object.keys(app.settings.items[0]), ['body']);
});

test('icons can be resolved without a build', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-icons-'));
  await fs.mkdir(path.join(dir, 'icons'));
  for (const f of ['icons/cat.png', 'icons/_cat.png', 'wall.png']) await fs.writeFile(path.join(dir, f), 'x');
  const icon = (v) => resolveIcon(v, dir, ({ rel, file }) => `${rel}|${path.relative(dir, file)}`);
  assert.deepEqual(await icon(' ♫ '), { text: '♫' });
  assert.deepEqual(await icon('cat.png'), { img: `icons/cat.png|${path.join('icons', 'cat.png')}` });
  assert.ok((await icon('github')).path);
  assert.ok((await icon('mail')).path);
  for (const v of [null, '', 'nosuchbrand', '_cat.png', '../../wall.png', 'no.png', 'Two words']) assert.equal(await icon(v), null, String(v));
  assert.equal((await findImage(dir, 'wall.png')).rel, 'wall.png');
  assert.deepEqual(BACKGROUND_LIMITS.pixel_size, { min: 2, max: 12, default: 0 });
});
