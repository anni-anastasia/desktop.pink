import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ApiError } from '../errors.mjs';
import { createStore } from '../store.mjs';
import createRoutes, { disposition, parseRange } from './files.mjs';

const real = fileURLToPath(new URL('../../test/configs/', import.meta.url));

// A small stand-in for http.mjs.
async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'admin-files-'));
  const config = { contentDir: path.join(root, 'configs'), dataDir: path.join(root, 'data'), maxUpload: 100_000 };
  await fs.cp(real, config.contentDir, { recursive: true });
  const store = createStore(config);
  await store.init();
  const routes = createRoutes({ config, store, log() {} }).map((r) => ({ ...r, test: new RegExp(`^${r.path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) }));
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const route = routes.find((r) => r.method === (req.method === 'HEAD' ? 'GET' : req.method) && r.test.test(url.pathname));
      let body;
      if (!route.raw && req.method === 'POST') body = JSON.parse(Buffer.concat(await req.toArray()).toString() || 'null');
      const result = await route.handler({ req, res, params: route.test.exec(url.pathname).groups ?? {}, query: url.searchParams, body, lang: 'en', session: {} });
      if (result !== res) res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } catch (e) {
      const known = e instanceof ApiError;
      res.writeHead(known ? e.status : 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: known ? e.code : e.stack } }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, body: body && typeof body === 'object' ? JSON.stringify(body) : body });
    const json = await r.json();
    return { status: r.status, ...json, code: json.error?.code };
  };
  const file = (rel) => `/api/file?path=${encodeURIComponent(rel)}`;
  return { config, store, base, call, file, port: server.address().port };
}

test('ranges and names of downloads', () => {
  assert.deepEqual(parseRange('bytes=0-4', 10), { start: 0, end: 4 });
  assert.deepEqual(parseRange('bytes=5-', 10), { start: 5, end: 9 });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=-30', 10), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=5-99', 10), { start: 5, end: 9 });
  for (const r of ['bytes=10-', 'bytes=-0', 'bytes=10-20']) assert.equal(parseRange(r, 10), false);
  for (const r of [undefined, 'x', 'bytes=-', 'bytes=5-2', 'bytes=0-1,3-4', 'items=0-1']) assert.equal(parseRange(r, 10), null);
  assert.equal(parseRange('bytes=0-', 0), false);
  assert.equal(disposition('inline', 'a"b\r\né\'(1).png'), `inline; filename="a_b__e_(1).png"; filename*=UTF-8''a%22b%0D%0A%C3%A9%27%281%29.png`);
  assert.equal(disposition('attachment', '猫.txt'), `attachment; filename="_.txt"; filename*=UTF-8''%E7%8C%AB.txt`);
});

test('downloads: types, headers and ranges', async (t) => {
  const { store, base, file } = await setup(t);
  await store.upload('gallery/files/x.svg', [Buffer.from('<svg/>')]);
  await store.upload('gallery/files/x.html', [Buffer.from('<script>')]);
  await store.upload('music/files/ä "1".mp3', [Buffer.from('0123456789')]);
  const svg = await fetch(base + file('gallery/files/x.svg'));
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.equal(svg.headers.get('content-security-policy'), "sandbox; default-src 'none'");
  assert.equal(svg.headers.get('x-content-type-options'), 'nosniff');
  const html = await fetch(base + file('gallery/files/x.html'));
  assert.equal(html.headers.get('content-type'), 'application/octet-stream');
  assert.match(html.headers.get('content-disposition'), /^attachment/);

  const song = base + file('music/files/ä "1".mp3');
  const full = await fetch(song);
  assert.equal(full.headers.get('content-length'), '10');
  assert.equal(await full.text(), '0123456789');
  const part = await fetch(song, { headers: { Range: 'bytes=2-4' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 2-4/10');
  assert.equal(await part.text(), '234');
  assert.equal(await (await fetch(song, { headers: { Range: 'bytes=2-4', 'If-Range': '"old"' } })).text(), '0123456789');
  const none = await fetch(song, { headers: { Range: 'bytes=10-' } });
  assert.equal(none.status, 416);
  assert.equal(none.headers.get('content-range'), 'bytes */10');
  const head = await fetch(song, { method: 'HEAD' });
  assert.equal(head.headers.get('content-length'), '10');
});

test('the policy applies to every route and to both ends of a move', async (t) => {
  const { store, call, file } = await setup(t);
  const forbidden = ['site.yaml', 'about/config.yaml', 'about/CONFIG.yaml', 'about/content.md', 'music/x.png', 'nothing/files/x.png', 'icons', 'about', 'music/files', 'x.txt'];
  for (const rel of forbidden) {
    assert.equal((await call('PUT', file(rel), 'x')).code, 'not_allowed', rel);
    assert.equal((await call('POST', '/api/files/delete', { path: rel })).code, 'not_allowed', rel);
    assert.equal((await call('POST', '/api/files/move', { from: 'music/files/README.txt', to: rel })).code, 'not_allowed', rel);
    assert.equal((await call('POST', '/api/files/move', { from: rel, to: 'music/files/x' })).code, 'not_allowed', rel);
  }
  for (const rel of ['site.yaml', 'about/config.yaml', 'about/content.md']) assert.equal((await call('GET', file(rel))).code, 'not_allowed');
  for (const rel of ['', '../x', '_private/blocklist.txt', '.changed', 'music/files/../../site.yaml']) {
    assert.equal((await call('GET', file(rel))).code, 'bad_path', rel);
    assert.equal((await call('POST', '/api/files/delete', { path: rel })).code, 'bad_path', rel);
  }
  assert.equal((await call('POST', '/api/files/delete', {})).code, 'bad_path');
  assert.equal((await call('PUT', file('icons/x.txt'), 'x')).code, 'file_type');
  for (const rel of ['icons/x.png', 'about/x.png', 'wall.jpg', 'blog/posts/hello-world/x.png', 'terminal/filesystem/etc/x']) assert.equal((await call('PUT', file(rel), 'x')).status, 200, rel);

  // Files inside a folder count too.
  await store.mkdir('gallery/files/a');
  await store.upload('gallery/files/a/x.exe', [Buffer.from('x')]);
  assert.equal((await call('POST', '/api/files/move', { from: 'gallery/files/a', to: 'blog/posts/a' })).code, 'file_type');
  assert.equal((await call('POST', '/api/files/move', { from: 'gallery/files/a', to: 'music/files/a' })).status, 200);
  assert.equal((await call('POST', '/api/files/mkdir', { path: 'about/dir' })).code, 'not_allowed');
  assert.equal((await call('POST', '/api/files/mkdir', { path: 'music/files/dir' })).status, 200);

  assert.deepEqual((await call('GET', '/api/files?path=about')).entries.map((e) => e.name), ['x.png']);
  assert.deepEqual((await call('GET', '/api/files?path=music/files')).entries.map((e) => e.name), ['a', 'dir', 'README.txt']);
  assert.ok((await call('GET', '/api/files?path=')).entries.every((e) => e.dir || e.name === 'wall.jpg'));
  assert.equal((await call('GET', '/api/files?path=nothing')).code, 'not_allowed');
});

test('uploads: overwrite, too large, interrupted', async (t) => {
  const { store, call, file, port, config } = await setup(t);
  const rel = 'music/files/a.mp3';
  assert.deepEqual(Object.keys(await call('PUT', file(rel), '123')).slice(0, 4), ['status', 'path', 'size', 'change']);
  assert.equal((await call('PUT', file(rel), '4')).code, 'exists');
  assert.equal((await call('PUT', `${file(rel)}&overwrite=1`, '4')).size, 1);
  assert.equal((await call('PUT', file('music/files/b.mp3'), 'x'.repeat(200_000))).code, 'too_large');
  // Without a Content-Length the size is only known at the end.
  const chunked = new ReadableStream({ start(c) { for (let i = 0; i < 30; i++) c.enqueue(new Uint8Array(10_000)); c.close(); } });
  const r = await fetch(`http://127.0.0.1:${port}${file('music/files/b.mp3')}`, { method: 'PUT', body: chunked, duplex: 'half' });
  assert.equal(r.status, 413);

  const socket = net.connect(port, '127.0.0.1');
  socket.write(`PUT ${file('music/files/c.mp3')} HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\nhalf`);
  const dir = path.join(config.contentDir, 'music/files');
  const waitFor = async (ready) => {
    for (let i = 0; i < 200; i++) {
      if (ready(await fs.readdir(dir))) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timeout: ${await fs.readdir(dir)}`);
  };
  await waitFor((names) => names.some((n) => n.startsWith('.upload-')));
  socket.destroy();
  await waitFor((names) => !names.some((n) => n.startsWith('.upload-')));
  assert.deepEqual((await store.list('music/files')).map((e) => e.name), ['a.mp3', 'README.txt']);
});

test('history: settings yes, private paths no', async (t) => {
  const { store, call } = await setup(t);
  const write = async (rel, text, options) => store.writeText(rel, text, { version: (await store.readText(rel, options))?.version ?? null, ...options });
  await write('_private/blocklist.txt', 'secret', { internal: true });
  await write('_private/blocklist.txt', 'other', { internal: true });
  await write('site.yaml', 'title: x\n');
  await write('about/config.yaml', 'use: text\n');
  await write('about/content.md', 'x');
  await call('POST', '/api/files/delete', { path: 'music/files/README.txt' });
  const { entries } = await call('GET', '/api/history');
  assert.deepEqual([...new Set(entries.map((e) => e.path))].sort(), ['about/config.yaml', 'about/content.md', 'music/files/README.txt', 'site.yaml']);
  const [secret] = await store.history({ path: '_private/blocklist.txt' });
  assert.equal((await call('GET', `/api/history/${secret.id}`)).code, 'not_found');
  assert.equal((await call('POST', `/api/history/${secret.id}/restore`)).code, 'not_found');
  assert.equal((await call('GET', '/api/history?path=_private/blocklist.txt')).code, 'bad_path');
  assert.equal((await call('GET', '/api/history?path=about/secret.key')).code, 'not_allowed');

  const [site] = (await call('GET', '/api/history?path=site.yaml')).entries;
  assert.match((await call('GET', `/api/history/${site.id}`)).text, /my desktop/);
  assert.equal((await call('POST', `/api/history/${site.id}/restore`)).path, 'site.yaml');
  assert.equal((await store.readYaml('site.yaml')).values.title, 'my desktop');

  // An icon that was deleted completely can come back.
  await store.remove('music', { top: true });
  const icon = (await call('GET', '/api/history?path=music')).entries.find((e) => e.path === 'music');
  assert.equal((await call('POST', `/api/history/${icon.id}/restore`)).status, 200);
  assert.ok(await store.readYaml('music/config.yaml'));
});

test('lists say what may be uploaded', async (t) => {
  const { call } = await setup(t);
  assert.deepEqual((await call('GET', '/api/files?path=music/files')).upload, { accept: null, limit: 100_000 });
  assert.ok((await call('GET', '/api/files?path=about')).upload.accept.includes('.png'));
  assert.equal((await call('GET', '/api/files?path=music')).upload, null);
});

test('thumbnails: small, only for photos, with the same rules', async (t) => {
  const { config, base } = await setup(t);
  const put = (rel, data) => fs.writeFile(path.join(config.contentDir, rel), data);
  const { default: sharp } = await import('sharp');
  const noise = Buffer.from(Array.from({ length: 400 * 400 * 3 }, (_, i) => (i * 7919) % 251));
  const photo = await sharp(noise, { raw: { width: 400, height: 400, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
  await put('gallery/files/photo.png', photo);
  await put('gallery/files/broken.png', Buffer.alloc(60_000, 'x'));
  await put('gallery/files/x.svg', `<svg>${' '.repeat(60_000)}</svg>`);
  const get = (rel) => fetch(`${base}/api/thumb?path=${encodeURIComponent(rel)}`);
  const small = await get('gallery/files/photo.png');
  assert.equal(small.headers.get('content-type'), 'image/webp');
  assert.equal(small.headers.get('content-security-policy'), "sandbox; default-src 'none'");
  assert.equal((await sharp(Buffer.from(await small.arrayBuffer())).metadata()).width, 320);
  assert.equal((await get('gallery/files/broken.png')).headers.get('content-length'), '60000');
  await put('gallery/files/bomb.png', await sharp({ create: { width: 12_000, height: 12_000, channels: 3, background: '#000' } }).png({ compressionLevel: 1 }).toBuffer());
  assert.equal((await get('gallery/files/bomb.png')).status, 413);
  const svg = await get('gallery/files/x.svg');
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.equal(svg.headers.get('content-security-policy'), "sandbox; default-src 'none'");
  assert.equal((await get('about/config.yaml')).status, 403);
  assert.equal((await get('../x.png')).status, 400);
});

test('history: an old version comes with the current text', async (t) => {
  const { store, call } = await setup(t);
  const { version } = await store.readText('about/content.md');
  await store.writeText('about/content.md', 'new', { version });
  const [old] = (await call('GET', '/api/history?path=about/content.md')).entries;
  assert.equal((await call('GET', `/api/history/${old.id}`)).current, 'new');
  await store.upload('music/files/x.mp3', [Buffer.from([0, 255, 1])]);
  await store.remove('music/files/x.mp3');
  const [gone] = (await call('GET', '/api/history?path=music/files/x.mp3')).entries;
  const answer = await call('GET', `/api/history/${gone.id}`);
  assert.deepEqual([answer.text, answer.current], [null, null]);
});
