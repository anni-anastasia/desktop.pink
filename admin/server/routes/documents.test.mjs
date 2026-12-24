import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ApiError } from '../errors.mjs';
import { createStore } from '../store.mjs';
import createRoutes, { checkHeader, renderPreview } from './documents.mjs';

const field = (name, type, extra = {}) => ({ path: [name], type, widget: 'input', label: name, show: true, required: false, ...extra });
const pages = {
  blog: {
    texts: [],
    documents: [{ folder: 'posts', title: 'Posts', body: true, header: [
      field('title', 'text', { required: true }), field('date', 'date', { required: true }), field('tags', 'list', { of: { ...field('', 'text'), path: [] } }), field('draft', 'bool'),
    ] }],
  },
  about: { documents: [], texts: [{ file: 'content.md', title: 'Text' }, { file: 'config.yaml', title: 'Mistake of a module' }, { file: 'new.md', title: 'New' }] },
};
const describe = async (_, id) => ({ page: pages[id] ?? { documents: [], texts: [] } });

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'admin-documents-'));
  const config = { contentDir: path.join(root, 'configs'), dataDir: path.join(root, 'data'), maxUpload: 100_000 };
  const write = async (rel, text) => {
    await fs.mkdir(path.dirname(path.join(config.contentDir, rel)), { recursive: true });
    await fs.writeFile(path.join(config.contentDir, rel), text);
  };
  await write('site.yaml', 'title: x\n');
  await write('blog/config.yaml', 'label: Blog\n');
  await write('about/config.yaml', 'use: text\n');
  await write('about/content.md', '---\r\nOnly a line\r\n---\r\nHello\r\n');
  await write('blog/posts/_template/index.md', '---\ntitle: T\n---\n');
  await write('blog/posts/flat.md', '---\ntitle: Flat\ndate: 2026-01-01\n---\nText\n');
  await write('blog/posts/full/index.md', '---\n# a comment\ntitle: Full\ndate: 2026-02-02 # day\nown: { a: 1 }\n---\nText\n');
  await write('blog/posts/full/photo.png', 'png');
  await write('blog/posts/wip/index.md', '---\ndraft: true\n---\n');
  await write('blog/posts/broken.md', '---\ntitle: "x\n---\n');
  await write('blog/posts/plain.md', 'no header');
  await write('blog/posts/only-images/x.png', 'png');
  const store = createStore(config);
  await store.init();
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const routes = createRoutes({ config, store, log() {} }, { describe });
  const call = async (method, url, body = {}, lang = 'en') => {
    const { pathname, searchParams } = new URL(url, 'http://x');
    try {
      return await routes.find((r) => r.method === method && r.path === pathname).handler({ query: searchParams, body, lang });
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return { status: e.status, code: e.code, details: e.details };
    }
  };
  const open = (rel) => call('GET', `/api/document?path=${encodeURIComponent(rel)}`);
  const text = (rel) => fs.readFile(path.join(config.contentDir, rel), 'utf8');
  const has = (rel) => fs.access(path.join(config.contentDir, rel)).then(() => true, () => false);
  return { config, store, call, open, text, has, write };
}

test('list: both forms, drafts and broken headers', async (t) => {
  const { call } = await setup(t);
  const { documents } = await call('GET', '/api/documents?id=blog&folder=posts');
  assert.deepEqual(documents.map((d) => [d.slug, d.path, d.folder]).sort(), [
    ['broken', 'blog/posts/broken.md', false], ['flat', 'blog/posts/flat.md', false], ['full', 'blog/posts/full/index.md', true],
    ['plain', 'blog/posts/plain.md', false], ['wip', 'blog/posts/wip/index.md', true],
  ]);
  const by = Object.fromEntries(documents.map((d) => [d.slug, d]));
  assert.equal(by.wip.header.draft, true);
  assert.equal(by.full.header.date, '2026-02-02');
  assert.equal(by.plain.header, null);
  assert.equal(by.broken.problem.code, 'yaml');
  for (const q of ['id=blog&folder=', 'id=blog&folder=../about', 'id=about&folder=posts', 'id=..&folder=posts', 'folder=posts']) {
    assert.equal((await call('GET', `/api/documents?${q}`)).code, 'not_allowed', q);
  }
});

test('only documents and texts that the page names', async (t) => {
  const { call, open, has } = await setup(t);
  const forbidden = [
    'site.yaml', 'blog/config.yaml', 'about/config.yaml', 'about/other.md', 'blog/content.md', 'blog/posts', 'blog/posts/full', 'blog/posts/full/photo.png',
    'blog/posts/full/other.md', 'blog/posts/full/deep/index.md', 'nothing/posts/x.md', 'blog/POSTS/flat.md',
  ];
  const bad = ['', '../site.yaml', 'blog/posts/../../site.yaml', '/etc/passwd', 'blog/posts/_template/index.md', 'blog/posts/.x.md', 'blog\\posts\\flat.md', 'blog/posts//flat.md', 'blog/posts/a\0.md'];
  for (const [paths, code] of [[forbidden, 'not_allowed'], [bad, 'bad_path']]) {
    for (const rel of paths) {
      assert.equal((await open(rel)).code, code, `GET ${rel}`);
      assert.equal((await call('PUT', '/api/document', { path: rel, changes: [], body: 'x', version: null })).code, code, `PUT ${rel}`);
      assert.equal((await call('POST', '/api/documents/rename', { path: rel, slug: 'new' })).code, code, `rename ${rel}`);
      assert.equal((await call('POST', '/api/documents/delete', { path: rel })).code, code, `delete ${rel}`);
    }
  }
  assert.equal((await call('POST', '/api/documents/delete', {})).code, 'bad_path');
  // Single texts can be changed, but they always stay.
  assert.equal((await call('POST', '/api/documents/delete', { path: 'about/content.md' })).code, 'not_allowed');
  assert.equal((await call('POST', '/api/documents/rename', { path: 'about/content.md', slug: 'x' })).code, 'not_allowed');
  assert.ok(await has('about/content.md'));
  assert.equal((await open('blog/posts/missing.md')).code, 'not_found');
  assert.equal((await call('POST', '/api/documents/delete', { path: 'blog/posts/missing/index.md' })).code, 'not_found');
});

test('links in configs/ are not followed', async (t) => {
  const { config, open, call } = await setup(t);
  await fs.symlink(path.join(config.contentDir, 'site.yaml'), path.join(config.contentDir, 'blog/posts/link.md'));
  assert.equal((await open('blog/posts/link.md')).code, 'bad_path');
  assert.ok(!(await call('GET', '/api/documents?id=blog&folder=posts')).documents.some((d) => d.slug === 'link'));
});

test('save: comments and unknown fields stay, conflicts and problems are reported', async (t) => {
  const { call, open, text } = await setup(t);
  const rel = 'blog/posts/full/index.md';
  const { version, header, body, values } = await open(rel);
  assert.deepEqual(values, { header, body });
  const saved = await call('PUT', '/api/document', { path: rel, changes: [{ path: ['title'], value: 'New' }], body: 'Other\n', version });
  assert.equal(await text(rel), '---\n# a comment\ntitle: New\ndate: 2026-02-02 # day\nown: { a: 1 }\n---\nOther\n');
  assert.ok(saved.change);
  assert.equal((await call('PUT', '/api/document', { path: rel, changes: [], body: 'x', version })).code, 'conflict');
  assert.equal((await call('PUT', '/api/document', { path: rel, changes: [], body: 'x' })).code, 'bad_request');
  assert.equal((await call('PUT', '/api/document', { path: rel, changes: [], body: 5, version: saved.version })).code, 'bad_request');
  assert.equal((await call('PUT', '/api/document', { path: 'blog/posts/none.md', changes: [], body: 'x', version: null })).code, 'not_found');

  // The way of useDraft().
  const url = `/api/document?path=${encodeURIComponent(rel)}`;
  const next = await call('PUT', url, { version: saved.version, changes: [{ path: ['header', 'tags'], value: ['a'] }, { path: ['body'], value: 'Third\n' }] });
  assert.deepEqual(next.values, { header: { title: 'New', date: '2026-02-02', own: { a: 1 }, tags: ['a'] }, body: 'Third\n' });
  const wrong = await call('PUT', url, { version: next.version, changes: [{ path: ['header', 'title'], value: null }, { path: ['header', 'date'], value: 'soon' }] }, 'de');
  assert.equal(wrong.status, 422);
  assert.deepEqual(wrong.details.problems.map((p) => p.path), [['header', 'title'], ['header', 'date']]);
  assert.equal(wrong.details.problems[0].message, 'Das fehlt noch');
  assert.equal((await call('PUT', url, { version: next.version, changes: [{ path: ['other'], value: 1 }] })).code, 'bad_request');
  assert.match(await text(rel), /Third/);
});

test('single texts: no header, CRLF stays, missing ones can be written', async (t) => {
  const { call, open, text } = await setup(t);
  const file = await open('about/content.md');
  assert.equal(file.header, null);
  assert.equal(file.body, '---\nOnly a line\n---\nHello\n');
  await call('PUT', '/api/document', { path: 'about/content.md', body: `${file.body}More\n`, version: file.version });
  assert.equal(await text('about/content.md'), '---\r\nOnly a line\r\n---\r\nHello\r\nMore\r\n');
  assert.equal((await call('PUT', '/api/document', { path: 'about/content.md', changes: [{ path: ['title'], value: 'x' }], version: (await open('about/content.md')).version })).code, 'bad_request');
  const missing = await open('about/new.md');
  assert.deepEqual([missing.body, missing.version], ['', null]);
  assert.ok((await call('PUT', '/api/document', { path: 'about/new.md', body: 'Hi', version: null })).version);
  assert.equal(await text('about/new.md'), 'Hi');
});

test('new documents: always a folder, never over another one', async (t) => {
  const { call, text, has } = await setup(t);
  const create = (slug, header = { title: 'A: b', date: '2026-03-03', draft: true }) => call('POST', '/api/documents', { id: 'blog', folder: 'posts', slug, header });
  const made = await create('new-post');
  assert.equal(made.path, 'blog/posts/new-post/index.md');
  assert.match(await text(made.path), /^---\ntitle: .*A: b.*\ndate: 2026-03-03\ndraft: true\n---\n$/);
  for (const slug of ['new-post', 'flat', 'full', 'only-images']) assert.equal((await create(slug)).code, 'exists', slug);
  for (const slug of ['', undefined, '../x', 'A', 'a b', 'a/b', '_x', 'ä', '-a', 'x'.repeat(101)]) assert.equal((await create(slug)).code, 'bad_path', String(slug));
  assert.equal((await create('empty', {})).code, 'invalid');
  assert.equal((await create('proto', JSON.parse('{"title":"x","date":"2026-01-01","__proto__":{"a":1}}'))).code, 'bad_request');
  assert.equal(await has('blog/posts/empty'), false);
  assert.equal((await call('POST', '/api/documents', { id: 'about', folder: 'posts', slug: 'x', header: {} })).code, 'not_allowed');
});

test('rename and delete: both forms, with images', async (t) => {
  const { call, has, store, open } = await setup(t);
  const rename = (rel, slug, extra) => call('POST', '/api/documents/rename', { path: rel, slug, ...extra });
  assert.equal((await rename('blog/posts/flat.md', 'full')).code, 'exists');
  assert.equal((await rename('blog/posts/full/index.md', 'flat')).code, 'exists');
  assert.equal((await rename('blog/posts/full/index.md', '../../about')).code, 'bad_path');
  assert.equal((await rename('blog/posts/flat.md', 'second')).path, 'blog/posts/second.md');
  assert.equal((await rename('blog/posts/full/index.md', 'third')).path, 'blog/posts/third/index.md');
  assert.ok(await has('blog/posts/third/photo.png') && !await has('blog/posts/full'));
  assert.ok((await rename('blog/posts/third/index.md', 'third')).path); // nothing to do
  assert.equal((await rename('blog/posts/second.md', 'second', { folder: true })).path, 'blog/posts/second/index.md');
  assert.equal((await open('blog/posts/second/index.md')).header.title, 'Flat');
  assert.equal(await has('blog/posts/second.md'), false);

  assert.ok((await call('POST', '/api/documents/delete', { path: 'blog/posts/third/index.md' })).change);
  assert.ok((await call('POST', '/api/documents/delete', { path: 'blog/posts/broken.md' })).change);
  assert.ok(!await has('blog/posts/third') && !await has('blog/posts/broken.md') && await has('blog/posts/second/index.md'));
  const trash = (await store.history({ path: 'blog/posts/third' })).find((e) => e.kind === 'deleted');
  await store.restore(trash.id);
  assert.ok(await has('blog/posts/third/photo.png'));
});

test('header: a draft may be incomplete, but not wrong', () => {
  const { header } = pages.blog.documents[0];
  const paths = (values) => checkHeader(header, values).map((p) => p.path.join('.'));
  assert.deepEqual(paths({}), ['title', 'date']);
  assert.deepEqual(paths({ draft: true }), []);
  assert.deepEqual(paths({ draft: true, date: '2026-02-31', tags: 'a' }), ['date', 'tags']);
  assert.deepEqual(paths({ title: ' ', date: '2026-01-01', draft: 'no', tags: ['a', {}] }), ['title', 'tags.1', 'draft']);
  assert.deepEqual(checkHeader([], { draft: 1 }).length, 1);
});

test('preview: clean HTML, images from configs/', async (t) => {
  const { call } = await setup(t);
  const attack = '<script>alert(1)</script><img src=x onerror=alert(1)><svg onload=alert(1)></svg><iframe src="/"></iframe><style>*{}</style>\n\n[a](javascript:alert(1)) <a href="data:text/html,x" onclick="x()">b</a><form action="/api/logout"><button>c</button></form>';
  const { html } = await call('POST', '/api/preview', { id: 'blog', folder: 'posts/full', text: attack });
  assert.doesNotMatch(html, /<script|onerror|onload|onclick|<svg|<iframe|<style|javascript:|data:|<form|<button/i);
  assert.match(html, /src="\/api\/file\?path=blog%2Fposts%2Ffull%2Fx"/);

  const src = (text, id = 'blog', folder = 'posts/full') => /(?:src|href)="([^"]*)"/.exec(renderPreview(text, id, folder))[1];
  const file = (rel) => `/api/file?path=${encodeURIComponent(rel)}`;
  assert.equal(src('![x](./my%20photo.png)'), file('blog/posts/full/my photo.png'));
  assert.equal(src('![x](a&b.png)'), file('blog/posts/full/a&b.png'));
  assert.equal(src('![x](../x.png)'), file('blog/posts/x.png'));
  assert.equal(src('![x](../../../site.yaml)'), '');
  assert.equal(src('![x](%2e%2e/%2e%2e/%2e%2e/site.yaml)'), '');
  assert.equal(src('![x](100%.png)', 'about', ''), file('about/100%.png'));
  assert.equal(src('![x](/other/x.png)'), '/other/x.png');
  assert.equal(src('[x](https://example.org/a)'), 'https://example.org/a');
  assert.equal(src('![x](x.png)', '', ''), '/x.png');
  assert.equal((await call('POST', '/api/preview', { id: '../x', text: '' })).code, 'not_allowed');
  assert.equal((await call('POST', '/api/preview', { id: 'blog', folder: '../x', text: '' })).code, 'bad_path');
  assert.equal((await call('POST', '/api/preview', { id: 'blog' })).code, 'bad_request');
  assert.equal((await call('POST', '/api/preview', { id: 'blog', text: '> '.repeat(5000) })).code, 'markdown');
});
