import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTo, placeholder, publish } from './build.mjs';
import { renderMarkdown } from './markdown.mjs';
import { MESSAGE_SETS, UI } from './messages.mjs';
import { contrast, loadTheme, PRESETS } from './theme.mjs';

const MODULES = fileURLToPath(new URL('../modules', import.meta.url));
const SITE = 'title: T\nurl: https://example.org\n';
const doc = (head, body = '') => `---\n${head}\n---\n${body}\n`;

async function setup(files = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-test-'));
  const put = async (f, text) => {
    await fs.mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await fs.writeFile(path.join(root, f), text);
  };
  const all = {
    'content/site.yaml': SITE,
    'content/about/config.yaml': 'use: text\nlabel: About\n',
    'content/about/content.md': 'Hello',
    'content/projects/config.yaml': 'label: Projects\n',
    'content/socials/config.yaml': 'label: Links\n',
    'content/blog/config.yaml': 'label: Blog\n',
    'content/blog/posts/one/index.md': doc('title: One\ndate: 2026-01-02', '![b](pic.png)'),
    'content/blog/posts/one/pic.png': 'x',
    'shell/index.html': '<html lang="en"><head><!--head--><script src="./assets/a.js"></script></head><body><!--boot--><!--fallback--></body></html>',
    ...files,
  };
  for (const [f, text] of Object.entries(all)) if (text !== null) await put(f, text);
  const dist = path.join(root, 'dist');
  const cfg = { contentDir: path.join(root, 'content'), shellDir: path.join(root, 'shell'), modulesDir: MODULES };
  const at = (f) => path.join(dist, 'current', f);
  return {
    root, dist, cfg, put,
    run: () => publish(cfg, dist),
    out: (f) => fs.readFile(at(f), 'utf8'),
    has: (f) => fs.access(at(f)).then(() => true, () => false),
    boot: async (f = 'index.html') => JSON.parse((await fs.readFile(at(f), 'utf8')).match(/id="boot">(.*?)<\/script>/s)[1]),
  };
}

async function everything(dir) {
  let all = '';
  for (const e of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    all += `${e.name}\n`;
    if (e.isFile()) all += await fs.readFile(path.join(e.parentPath, e.name), 'utf8');
  }
  return all;
}

test('builds pages, post, assets, feed, sitemap and favicon', async () => {
  const s = await setup();
  const r = await s.run();
  assert.deepEqual([r.windows, r.pages, r.terms, r.warnings], [4, 1, null, []]);
  const html = await s.out('blog/one/index.html');
  assert.match(html, /og:title" content="One – T"/);
  assert.match(html, /src="\/blog\/one\/pic\.png"/);
  assert.match(html, /src="\/assets\/a\.js"/);
  assert.match(await s.out('about/index.html'), /<title>About – T</);
  assert.match(await s.out('rss.xml'), /https:\/\/example\.org\/blog\/one\/pic\.png/);
  assert.match(await s.out('sitemap.xml'), /\/about</);
  for (const f of ['blog/one/pic.png', 'favicon.svg', 'theme.css', '404.html']) assert.ok(await s.has(f), f);
});

test('minimal website: only site.yaml', async () => {
  const s = await setup();
  for (const f of ['about', 'projects', 'socials', 'blog']) await fs.rm(path.join(s.root, 'content', f), { recursive: true });
  await s.run();
  assert.deepEqual((await s.boot()).site.apps.map((a) => a.id), []);
});

test('address with a path applies to all internal links', async () => {
  const s = await setup({
    'content/site.yaml': 'title: T\nurl: https://example.org/me/\n',
    'content/about/content.md': '[x](/blog) ![p](p.png)',
  });
  await s.run();
  for (const f of ['index.html', 'about/index.html', 'blog/one/index.html', '404.html']) {
    const html = await s.out(f);
    for (const [, url] of html.matchAll(/(?:href|src)=\\?"(\/[^"\\]*)/g)) assert.match(url, /^\/me\//, `${f}: ${url}`);
  }
  assert.match(await s.out('about/index.html'), /canonical" href="https:\/\/example\.org\/me\/about"/);
  assert.match(await s.out('rss.xml'), /src="https:\/\/example\.org\/me\/blog\/one\/pic\.png"/);
});

test('drafts and _private never appear in the result', async () => {
  const s = await setup({
    'content/blog/posts/hush/index.md': doc('title: Hush\ndate: 2026-01-03\ndraft: true', 'hush'),
    'content/blog/posts/hush/hush.png': 'x',
    'content/hush2/config.yaml': 'use: text\nenabled: false\nlabel: Hush\n',
    'content/hush2/content.md': 'hush',
    'content/about/_hush.png': 'x',
    'content/_private/hush.txt': 'hush',
    'content/_private/hush.png': 'x',
  });
  await s.run();
  assert.doesNotMatch(await everything(s.dist), /hush/i);
  for (const image of ['_private/hush.png', '../shell/hush.png']) {
    await s.put('content/site.yaml', `${SITE}background:\n  type: image\n  image: ${image}\n`);
    await assert.rejects(s.run(), /not found/);
  }
});

test('a typo in draft does not publish by accident', async () => {
  const s = await setup({ 'content/blog/posts/x.md': doc('title: X\ndate: 2026-01-01\ndraft: yep') });
  await assert.rejects(s.run(), /draft: must be true or false/);
});

test('errors keep the last version online and name file and line', async () => {
  const s = await setup();
  await s.run();
  const before = await s.out('index.html');
  const file = 'content/socials/config.yaml';
  await s.put(file, 'settings:\n  items:\n    - name: A\n      url: https://a.example\n\n     - name: B\n       url: https://b.example\n');
  await assert.rejects(s.run(), (e) => /^socials\/config\.yaml, line \d+: /.test(e.problems[0]) && /exactly below/.test(e.problems[1]));
  await s.put(file, '');
  await assert.rejects(s.run(), /socials\/config\.yaml: file is empty/);
  await s.put(file, '# only a comment\n');
  await s.run();
  await s.put('content/blog/posts/x.md', '---\ntitle: "x\n---\n');
  await assert.rejects(s.run(), /posts\/x\.md, line/);
  assert.equal(await s.out('index.html'), before);
});

test('messages follow the language of the website, even if site.yaml is broken', async () => {
  const s = await setup({ 'content/site.yaml': 'lang: de\ntitle: "T\n' });
  await assert.rejects(s.run(), /site\.yaml, Zeile/);
});

test('both languages are complete', () => {
  assert.deepEqual(Object.keys(MESSAGE_SETS.de), Object.keys(MESSAGE_SETS.en));
  assert.deepEqual(Object.keys(UI.de), Object.keys(UI.en));
});

for (const [name, body] of [['text', 'A FORBIDDEN word'], ['formatting', 'for**bid**den'], ['soft hyphen', 'for\u00ADbidden']]) {
  test(`blocklist: ${name}`, async () => {
    const s = await setup({ 'content/site.yaml': `${SITE}blocklist: _private/list.txt\n`, 'content/_private/list.txt': '# note\nforbidden\n' });
    assert.equal((await s.run()).terms, 1);
    await s.put('content/blog/posts/two.md', doc('title: Two\ndate: 2026-02-02', body));
    await assert.rejects(s.run(), /Blocklist: "forbidden"/);
    assert.equal(await s.has('blog/two/index.html'), false);
  });
}

test('blocklist: file names count, and a missing list blocks publishing', async () => {
  const s = await setup({
    'content/site.yaml': `${SITE}blocklist: _private/list.txt\n`, 'content/_private/list.txt': 'forbidden\n', 'content/blog/posts/one/forbidden.png': 'x',
  });
  await assert.rejects(s.run(), /Blocklist/);
  await fs.rm(path.join(s.root, 'content/_private/list.txt'));
  await assert.rejects(s.run(), /not readable/);
});

test('scripts are removed, embedded JSON stays intact', async () => {
  const html = renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1))');
  assert.match(html, /<a>a<\/a>/);
  assert.doesNotMatch(html, /script|onerror/);
  const s = await setup({ 'content/blog/posts/x.md': doc('title: "</script><b>$&"\ndate: 2026-01-01', '`</script>`') });
  await s.run();
  assert.equal((await s.boot('blog/x/index.html')).site.apps.find((a) => a.id === 'blog').routes.find((r) => r.path === 'x').title, '</script><b>$&');
  assert.match((await s.boot('blog/x/index.html')).page.data.html, /<code>/);
});

test('addresses, headers and texts that would stop the build name their file', async () => {
  for (const url of ['https://a:99999', 'https://[', 'https://a%']) {
    const s = await setup({ 'content/site.yaml': `title: T\nurl: "${url}"\n` });
    await assert.rejects(s.run(), (e) => /"url" must look like/.test(e.problems[0]), url);
  }
  const many = Array.from({ length: 30_000 }, (_, i) => `k${i}: 1`).join('\n');
  const s = await setup({
    'content/blog/posts/deep.md': doc('title: X\ndate: 2026-02-01', '> '.repeat(5000)),
    'content/blog/posts/long.md': doc(`title: X\ndate: 2026-02-01\n${many}`),
    'content/blog/posts/alias.md': doc(`title: X\ndate: 2026-02-01\na: &a [x]\nb: [${Array(50).fill('*a').join(', ')}]`),
    'content/about/content.md': '> '.repeat(5000),
  });
  await assert.rejects(s.run(), (e) => {
    for (const part of [/deep\.md: this Markdown/, /long\.md: the header is too long/, /alias\.md, line/, /^about\/content\.md: this Markdown/]) assert.ok(e.problems.some((p) => part.test(p)), String(part));
    return e.problems.length === 4;
  });
});

test('invalid links, dates, names and windows are reported together', async () => {
  const s = await setup({
    'content/site.yaml': `${SITE}desktop: [about, socials, blog, nope]\n`,
    'content/socials/config.yaml': 'settings:\n  items:\n    - name: A\n      url: javascript:alert(1)\n',
    'content/blog/posts/Bad Name.md': doc('title: X\ndate: 2026-02-01'),
    'content/blog/posts/x.md': doc('title: X\ndate: 2026-02-31'),
    'content/media/config.yaml': 'use: text\n',
  });
  await assert.rejects(s.run(), (e) => {
    const all = e.problems.join('\n');
    for (const part of ['nope', 'items: A: url', 'Bad Name', 'x.md: "date"', 'reserved']) assert.ok(all.includes(part), part);
    return true;
  });
});

test('desktop: order, labels, links and icon types', async () => {
  const s = await setup({
    'content/icons/me.png': 'x',
    'content/site.yaml': `${SITE}desktop: [about, blog, out]\nstart_windows: [blog]\n`,
    'content/about/config.yaml': 'use: text\nlabel: Me\nicon: me.png\n',
    'content/out/config.yaml': 'use: link\nlabel: Out\nicon: github\nsettings:\n  url: https://example.net\n',
  });
  const r = await s.run();
  const { site } = await s.boot();
  assert.deepEqual(site.apps.map((a) => a.label), ['Me', 'Blog', 'Out']);
  assert.deepEqual(site.apps[0].icon, { img: '/media/icons/me.png' });
  assert.ok(site.apps[2].icon.path);
  assert.deepEqual(site.startWindows, ['blog']);
  assert.ok(await s.has('media/icons/me.png'));
  assert.equal(site.apps[2].url, 'https://example.net');
  assert.equal(await s.has('out/index.html'), false);
  assert.match(r.warnings.join('\n'), /projects: not listed/);
});

test('hidden: active without an icon, everything else is off', async () => {
  const s = await setup({ 'content/site.yaml': `${SITE}desktop: [about]\nhidden: [blog]\n` });
  const r = await s.run();
  const { site } = await s.boot();
  assert.deepEqual(site.apps.map((a) => [a.id, !!a.hidden]), [['about', false], ['blog', true]]);
  assert.ok(await s.has('blog/one/index.html'));
  assert.ok(await s.has('rss.xml'));
  assert.equal(await s.has('projects/index.html'), false);
  assert.doesNotMatch(await s.out('sitemap.xml'), /blog/);
  assert.doesNotMatch((await s.out('index.html')).match(/<noscript>.*<\/noscript>/s)[0], /blog/i);
  assert.doesNotMatch(r.warnings.join('\n'), /blog: not listed/);

  // In both lists, or without "desktop": hidden wins, and it does not open by itself.
  for (const desktop of ['desktop: [about, blog]\n', '']) {
    await s.put('content/site.yaml', `${SITE}${desktop}hidden: [about]\n`);
    await s.run();
    const { site: both } = await s.boot();
    assert.deepEqual(both.apps.filter((a) => a.hidden).map((a) => a.id), ['about']);
    assert.deepEqual(both.startWindows, ['blog']);
  }
  await s.put('content/site.yaml', `${SITE}hidden: [about]\nstart_windows: [about]\n`);
  await s.run();
  assert.deepEqual((await s.boot()).site.startWindows, ['about']);

  await s.put('content/site.yaml', `${SITE}hidden: [nope]\n`);
  await assert.rejects(s.run(), /site\.yaml: hidden: "nope" is unknown/);
});

test('theme: presets are readable, overrides work, mistakes are reported', async () => {
  for (const name of Object.keys(PRESETS)) {
    const ctx = { t: MESSAGE_SETS.en, problems: [], warnings: [] };
    const c = loadTheme(name, ctx);
    assert.deepEqual([ctx.problems, ctx.warnings], [[], []], name);
    assert.ok(contrast(c.title_text, c.accent_dark) >= 4.5, name);
  }
  const s = await setup({ 'content/site.yaml': `${SITE}theme:\n  preset: mint\n  accent: "#123456"\n` });
  const r = await s.run();
  assert.match(await s.out('theme.css'), /--accent: #123456/);
  assert.match(r.warnings.join(), /hard to read/);
  await s.put('content/site.yaml', `${SITE}theme:\n  accent: #ff0000\n`);
  await assert.rejects(s.run(), /not a color/);
});

test('one-time build: replaces its own result, never a foreign folder', async () => {
  const s = await setup();
  const out = path.join(s.root, 'out');
  await buildTo(s.cfg, out);
  await fs.writeFile(path.join(out, 'old.html'), '');
  await buildTo(s.cfg, out);
  assert.equal((await fs.readdir(out)).includes('old.html'), false);
  await assert.rejects(buildTo(s.cfg, s.cfg.contentDir), /other files/);
  assert.ok((await fs.readdir(s.cfg.contentDir)).includes('site.yaml'));
});

test('placeholder first, then releases are cleaned up', async () => {
  const s = await setup();
  await placeholder(s.dist, 'wait');
  assert.match(await s.out('index.html'), /wait/);
  for (let i = 0; i < 5; i++) {
    await s.run();
    await new Promise((r) => setTimeout(r, 5));
  }
  await placeholder(s.dist, 'wait');
  assert.doesNotMatch(await s.out('index.html'), /wait/);
  assert.equal((await fs.readdir(path.join(s.dist, 'releases'))).length, 3);
});
