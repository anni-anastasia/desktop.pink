import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ApiError } from './errors.mjs';
import { createHttpServer } from './http.mjs';

let root;
let server;
let port;
const logs = [];
const seen = { calls: 0, aborted: null };
const auth = { session: async (req, { cookieOnly }) => (req.headers.cookie === 'stolen' ? cookieOnly && { state: 'ok' } : ({ ok: { state: 'ok' }, new: { state: 'change-password' } })[req.headers.cookie] ?? null) };

const routes = [
  { method: 'GET', path: '/api/open', public: true, handler: ({ lang, query }) => ({ lang, q: query.get('q') }) },
  { method: 'POST', path: '/api/open', public: true, handler: ({ body }) => { seen.calls++; return { body }; } },
  { method: 'GET', path: '/api/items/:id', public: true, handler: ({ params }) => params },
  { method: 'GET', path: '/api/items/fixed', public: true, handler: () => 'fixed' },
  { method: 'GET', path: '/api/closed', handler: ({ session }) => session },
  { method: 'POST', path: '/api/closed', handler: ({ body }) => { seen.calls++; return { size: JSON.stringify(body).length }; } },
  { method: 'GET', path: '/api/picture', cookieOnly: true, handler: () => 'picture' },
  { method: 'POST', path: '/api/picture', cookieOnly: true, handler: () => 'changed' },
  { method: 'POST', path: '/api/password', handler: () => undefined },
  { method: 'GET', path: '/api/known', public: true, handler: () => { throw new ApiError(429, 'too_many', 'Slow', { retryAfter: 7 }); } },
  { method: 'GET', path: '/api/bug', public: true, handler: () => { throw new Error('secret /path'); } },
  { method: 'GET', path: '/api/own', public: true, handler: ({ res }) => { res.end('own'); return res; } },
  {
    method: 'PUT', path: '/api/raw', public: true, raw: true,
    async handler({ req }) {
      let size = 0;
      try { for await (const c of req) size += c.length; } catch (e) { seen.aborted?.(e); throw e; }
      return { size };
    },
  },
  {
    method: 'PUT', path: '/api/full', public: true, raw: true,
    async handler({ req }) {
      let size = 0;
      const disk = new Writable({ write(c, _, cb) { size += c.length; cb(size > 1e5 ? new ApiError(413, 'too_large', 'Full') : null); } });
      await pipeline(req, disk);
    },
  },
];

const start = async (config, limits) => {
  const s = createHttpServer({ config, routes, auth, log: (...a) => logs.push(a.join(' ')), limits });
  await new Promise((r) => { s.listen(0, '127.0.0.1', r); });
  return s;
};

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-http-'));
  const ui = path.join(root, 'ui');
  await fs.mkdir(path.join(ui, 'assets'), { recursive: true });
  await fs.writeFile(path.join(ui, 'index.html'), '<meta content="__NONCE__"><style nonce="__NONCE__"></style>');
  await fs.writeFile(path.join(ui, 'assets/a.js'), 'let a;');
  await fs.writeFile(path.join(ui, 'empty.txt'), '');
  await fs.writeFile(path.join(root, 'secret.txt'), 'TOPSECRET');
  await fs.mkdir(path.join(root, 'ui-other'));
  await fs.writeFile(path.join(root, 'ui-other/secret.txt'), 'TOPSECRET');
  await fs.symlink(path.join(root, 'secret.txt'), path.join(ui, 'link.txt'));
  await fs.symlink(root, path.join(ui, 'assets/out'));
  server = await start({ uiDir: ui }, { linger: 3000 });
  ({ port } = server.address());
});
after(async () => {
  server.closeAllConnections();
  await new Promise((r) => { server.close(r); });
  await fs.rm(root, { recursive: true, force: true });
});

function request(method, url, { headers = {}, body, at = port } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ port: at, host: '127.0.0.1', method, path: url, agent: false, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c)).on('error', reject).on('end', () => {
        const text = Buffer.concat(chunks).toString();
        let json;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json, code: json?.error?.code });
      });
    }).on('error', reject);
    req.end(body);
  });
}
const post = (url, body, headers = {}) => request('POST', url, {
  body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json', ...headers },
});

// Sends bytes as they are and returns everything until the connection ends.
function raw(text, { at = port, onData } = {}) {
  return new Promise((resolve) => {
    let got = '';
    const socket = net.connect(at, '127.0.0.1', () => socket.write(text));
    socket.on('data', (d) => { got += d; onData?.(socket, got); }).on('error', () => {}).on('close', () => resolve(got));
  });
}

const HEADERS = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin', 'x-robots-tag': 'noindex',
};
const CSP = /^default-src 'none'; script-src 'self'; style-src 'self' 'nonce-[\w+/=]{24}'; img-src 'self' blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'$/;

test('Routes: parameters, query, language, own answers', async () => {
  assert.deepEqual((await request('GET', '/api/open?q=a%20b', { headers: { 'X-Lang': 'de' } })).json, { lang: 'de', q: 'a b' });
  assert.equal((await request('GET', '/api/open', { headers: { 'X-Lang': 'fr' } })).json.lang, 'en');
  assert.deepEqual((await request('GET', '/api/items/%C3%A4%20b')).json, { id: 'ä b' });
  assert.equal((await request('GET', '/api/items/fixed')).json, 'fixed');
  assert.equal((await request('GET', '/api/own')).text, 'own');
  const head = await request('HEAD', '/api/open');
  assert.deepEqual([head.status, head.text], [200, '']);
  assert.equal((await request('GET', '/api/nothing')).code, 'not_found');
  assert.equal((await request('GET', '/api')).code, 'not_found');
  assert.equal((await request('GET', '/api/items/')).code, 'not_found');
  const wrong = await post('/api/items/a', {});
  assert.deepEqual([wrong.status, wrong.code, wrong.headers.allow], [405, 'method_not_allowed', 'GET, HEAD']);
  assert.throws(() => createHttpServer({ config: {}, auth, routes: [routes[2], { ...routes[2], path: '/api/items/:name' }] }), /twice/);
});

test('Malformed addresses', async () => {
  for (const url of ['/api/items/%', '/api/items/%ff', '/api/items/a%2Fb', '/api/items/%2e%2e', '/api/items/a%00', '/%E0%A4%A']) {
    assert.equal((await request('GET', url)).status, 400, url);
  }
  for (const url of ['http://evil/api/open', '*', 'api/open']) {
    assert.match(await raw(`GET ${url} HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n`), /^HTTP\/1.1 400 /, url);
  }
});

test('Errors', async () => {
  const known = await request('GET', '/api/known');
  assert.deepEqual([known.status, known.json, known.headers['retry-after']], [429, { error: { code: 'too_many', message: 'Slow', details: { retryAfter: 7 } } }, '7']);
  logs.length = 0;
  const bug = await request('GET', '/api/bug?token=abc');
  assert.deepEqual([bug.status, bug.json], [500, { error: { code: 'internal', message: 'Internal error' } }]);
  assert.match(logs.join(), /secret \/path[^]*http\.test\.mjs/);
  assert.doesNotMatch(logs.join(), /token=abc/);
});

test('Sessions are checked before the handler', async () => {
  assert.deepEqual((await request('GET', '/api/closed')).status, 401);
  assert.equal((await request('GET', '/api/closed', { headers: { Cookie: 'ok' } })).json.state, 'ok');
  assert.equal((await request('GET', '/api/closed', { headers: { Cookie: 'new' } })).code, 'change_password');
  assert.equal((await post('/api/password', {}, { Cookie: 'new' })).status, 204);
  assert.equal((await post('/api/password', {})).status, 401);
  assert.equal((await request('GET', '/api/closed', { headers: { Cookie: 'stolen' } })).status, 401);
  assert.equal((await request('GET', '/api/picture', { headers: { Cookie: 'stolen' } })).status, 200);
  assert.equal((await post('/api/picture', {}, { Cookie: 'stolen' })).status, 401, 'only for reading');
});

test('Only the own origin may change something', async () => {
  seen.calls = 0;
  const own = `127.0.0.1:${port}`;
  const bad = [undefined, 'null', '', 'http://evil.example', `http://127.0.0.1:${port + 1}`, 'http://127.0.0.1', `http://${own}.evil.example`,
    `http://evil.example/${own}`, `http://x@${own}`, `file://${own}`, own, `http://${own}, http://${own}`];
  for (const origin of bad) {
    for (const url of ['/api/open', '/api/closed']) {
      const headers = { 'Content-Type': 'application/json', Cookie: 'ok', ...(origin !== undefined && { Origin: origin }) };
      const r = await request('POST', url, { headers, body: '{}' });
      assert.deepEqual([r.status, r.code], [403, 'bad_origin'], String(origin));
    }
  }
  assert.equal(seen.calls, 0);
  assert.equal((await request('DELETE', '/api/open')).code, 'bad_origin');
  assert.equal((await request('POST', '/')).code, 'bad_origin');
  assert.equal((await post('/api/open', {}, { 'X-Forwarded-Proto': 'https' })).code, 'bad_origin');
  assert.equal((await post('/api/open', {}, { 'X-Forwarded-Proto': 'https', Origin: `https://${own}` })).status, 200);
  assert.equal((await post('/api/open', {}, { Origin: 'https://Admin.example', Host: 'admin.example' })).status, 200);
});

test('Exactly one Host header', async () => {
  assert.match(await raw('GET /api/open HTTP/1.1\r\nConnection: close\r\n\r\n'), /^HTTP\/1.1 400 [^]*nosniff/);
  assert.match(await raw('GET /api/open HTTP/1.1\r\nHost: a\r\nHost: b\r\nConnection: close\r\n\r\n'), /^HTTP\/1.1 400 /);
});

test('JSON bodies', async () => {
  assert.deepEqual((await post('/api/open', { a: 1 })).json, { body: { a: 1 } });
  assert.deepEqual((await post('/api/open', '', { 'Content-Length': 0 })).json, { body: {} });
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/jsonx', '']) {
    assert.equal((await post('/api/open', '{}', { 'Content-Type': type })).status, 415, type);
  }
  assert.equal((await post('/api/open', '{}', { 'Content-Type': 'Application/JSON; charset=utf-8' })).status, 200);
  for (const text of ['{', 'null', '5', '"a"', Buffer.from([0x7b, 0xff, 0x7d])]) assert.equal((await post('/api/open', text)).code, 'bad_json');
});

test('Too large bodies get an answer, with and without a length', async () => {
  const big = JSON.stringify({ a: 'x'.repeat(6 * 1024 * 1024) });
  const known = await post('/api/closed', big, { Cookie: 'ok', 'Content-Length': Buffer.byteLength(big) });
  assert.deepEqual([known.status, known.code, known.headers.connection], [413, 'too_large', 'close']);
  const chunked = await post('/api/closed', big, { Cookie: 'ok', 'Transfer-Encoding': 'chunked' });
  assert.equal(chunked.status, 413);
  assert.equal((await post('/api/closed', 'x'.repeat(5 * 1024 * 1024 + 1), { Cookie: 'ok' })).status, 413);
  assert.equal((await post('/api/closed', `"${'x'.repeat(5 * 1024 * 1024 - 2)}"`, { Cookie: 'ok' })).code, 'bad_json');
  // Without a login only a little is read.
  assert.equal((await post('/api/open', { a: 'x'.repeat(8000) })).status, 200);
  assert.deepEqual([(await post('/api/open', { a: 'x'.repeat(8200) })).code, (await post('/api/open', big, { 'Transfer-Encoding': 'chunked' })).code], ['too_large', 'too_large']);
});

test('Rejected uploads: the client gets the answer although it is still sending', async () => {
  const body = Buffer.alloc(20 * 1024 * 1024);
  const foreign = await request('PUT', '/api/raw', { body, headers: { Origin: 'http://evil.example', 'Content-Length': body.length } });
  assert.deepEqual([foreign.status, foreign.code], [403, 'bad_origin']);
  const full = await request('PUT', '/api/full', { body, headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Length': body.length } });
  assert.deepEqual([full.status, full.code], [413, 'too_large']);
  const fine = await request('PUT', '/api/raw', { body, headers: { Origin: `http://127.0.0.1:${port}` } });
  assert.equal(fine.json.size, body.length);
});

test('A rejected connection is not used again and does not stay open', async () => {
  const s = await start({ uiDir: root }, { linger: 150 });
  const at = s.address().port;
  seen.calls = 0;
  const next = `POST /api/open HTTP/1.1\r\nHost: a\r\nOrigin: http://a\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}`;
  const first = 'POST /api/open HTTP/1.1\r\nHost: a\r\nOrigin: http://b\r\nContent-Length: 10\r\n\r\n';
  const got = await raw(first, { at, onData: (socket) => { if (!socket.sent) { socket.sent = true; socket.write(`0123456789${next}`); } } });
  assert.equal(got.match(/HTTP\/1.1 /g).length, 1);
  assert.equal(seen.calls, 0);
  // Never sends the rest.
  assert.match(await raw(first, { at }), /^HTTP\/1.1 403 [^]*bad_origin/);
  s.close();
});

test('Expect: 100-continue is only confirmed when the body is wanted', async () => {
  const head = (origin, expect = '100-continue') => `PUT /api/raw HTTP/1.1\r\nHost: a\r\nOrigin: http://${origin}\r\nContent-Length: 3\r\nExpect: ${expect}\r\nConnection: close\r\n\r\n`;
  const onData = (socket, got) => { if (/100 Continue\r\n\r\n$/.test(got)) socket.write('abc'); };
  assert.match(await raw(head('a'), { onData }), /^HTTP\/1.1 100 Continue\r\n\r\nHTTP\/1.1 200 [^]*"size":3/);
  assert.match(await raw(head('b'), { onData: (s, got) => got.includes('bad_origin') && s.end() }), /^HTTP\/1.1 403 /);
});

test('Slow JSON bodies end', async () => {
  const s = await start({ uiDir: root }, { linger: 50, publicBodyTime: 50 });
  const got = await raw('POST /api/open HTTP/1.1\r\nHost: a\r\nOrigin: http://a\r\nContent-Type: application/json\r\nContent-Length: 9\r\n\r\n{', { at: s.address().port });
  assert.match(got, /^HTTP\/1.1 408 /);
  s.close();
});

test('Slow headers end, slow uploads do not', async () => {
  const s = await start({ uiDir: root }, { headers: 100 });
  const at = s.address().port;
  assert.equal(s.requestTimeout, 0);
  assert.match(await raw('GET / HTTP/1.1\r\nHost:', { at }), /^HTTP\/1.1 408 [^]*nosniff/);
  const got = await new Promise((resolve) => {
    let text = '';
    let timer;
    const c = net.connect(at, '127.0.0.1', () => {
      c.write('PUT /api/raw HTTP/1.1\r\nHost: a\r\nOrigin: http://a\r\nContent-Length: 5\r\nConnection: close\r\n\r\n');
      timer = setInterval(() => c.write('x'), 80);
    });
    c.on('data', (d) => { clearInterval(timer); text += d; }).on('error', () => {}).on('close', () => { clearInterval(timer); resolve(text); });
  });
  assert.match(got, /"size":5/);
  s.close();
});

test('Clients that disconnect do not disturb the server', async () => {
  logs.length = 0;
  const aborted = new Promise((resolve) => { seen.aborted = resolve; });
  const c = net.connect(port, '127.0.0.1', () => {
    c.write('PUT /api/raw HTTP/1.1\r\nHost: a\r\nOrigin: http://a\r\nContent-Length: 1000\r\n\r\nabc', () => setTimeout(() => c.resetAndDestroy(), 20));
  });
  assert.ok(await aborted);
  await new Promise((resolve) => {
    const d = net.connect(port, '127.0.0.1', () => {
      d.write('POST /api/open HTTP/1.1\r\nHost: a\r\nOrigin: http://a\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{', () => setTimeout(() => d.resetAndDestroy(), 20));
    });
    d.on('close', resolve);
  });
  assert.equal((await request('GET', '/api/open')).status, 200);
  assert.deepEqual(logs, []);
});

test('Static files and index.html', async () => {
  const js = await request('GET', '/assets/a.js');
  assert.deepEqual([js.text, js.headers['content-type'], js.headers['cache-control']], ['let a;', 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable']);
  const head = await request('HEAD', '/assets/a.js');
  assert.deepEqual([head.text, head.headers['content-length']], ['', '6']);
  assert.deepEqual([(await request('GET', '/empty.txt')).status, (await request('GET', '/empty.txt')).text], [200, '']);
  const missing = await request('GET', '/assets/b.js');
  assert.deepEqual([missing.status, missing.headers['cache-control']], [404, 'no-store']);
  const nonces = new Set();
  for (const url of ['/', '/', '/index.html', '/some/page', '/?a=b']) {
    const r = await request('GET', url);
    const [, nonce] = /'nonce-([^']+)'/.exec(r.headers['content-security-policy']);
    assert.equal(r.text, `<meta content="${nonce}"><style nonce="${nonce}"></style>`);
    assert.equal(r.headers['cache-control'], 'no-store');
    nonces.add(nonce);
  }
  assert.equal(nonces.size, 5);
});

test('Nothing outside of uiDir can be read', async () => {
  const urls = ['/../secret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '/assets/..%2f..%2fsecret.txt',
    '/%252e%252e/secret.txt', '/../ui-other/secret.txt', '/link.txt', '/assets/out/secret.txt', '/secret.txt%00', '/assets/a.js%00.txt', '//secret.txt', `/${encodeURIComponent(path.join(root, 'secret.txt'))}`, path.join('/', root, 'secret.txt')];
  for (const url of urls) {
    const got = await raw(`GET ${url} HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n`);
    assert.match(got, /^HTTP\/1.1 (200|400|404) /, url);
    assert.doesNotMatch(got, /TOPSECRET/, url);
  }
});

test('A missing interface is explained', async () => {
  const s = await start({ uiDir: path.join(root, 'missing') });
  const r = await request('GET', '/', { at: s.address().port });
  assert.equal(r.status, 503);
  assert.match(r.text, /build:admin/);
  s.close();
});

test('Security headers are on every kind of answer', async () => {
  const own = { Origin: `http://127.0.0.1:${port}` };
  const all = {
    200: [await request('GET', '/'), await request('GET', '/assets/a.js'), await request('GET', '/api/open'), await request('GET', '/api/own')],
    204: [await post('/api/password', {}, { Cookie: 'ok' })],
    400: [await request('GET', '/api/%'), await post('/api/open', '{')],
    401: [await request('GET', '/api/closed')],
    403: [await request('POST', '/api/open')],
    404: [await request('GET', '/api/x'), await request('GET', '/assets/x')],
    405: [await request('DELETE', '/api/open', { headers: own }), await request('PUT', '/', { headers: own })],
    413: [await post('/api/closed', 'x'.repeat(5 * 1024 * 1024 + 1), { Cookie: 'ok' })],
    415: [await post('/api/open', 'x', { 'Content-Type': 'text/plain' })],
    429: [await request('GET', '/api/known')],
    431: [await request('GET', '/', { headers: { 'X-Long': 'x'.repeat(20_000) } })],
    500: [await request('GET', '/api/bug')],
  };
  for (const [status, answers] of Object.entries(all)) {
    for (const r of answers) {
      assert.equal(r.status, Number(status));
      for (const [k, v] of Object.entries(HEADERS)) assert.equal(r.headers[k], v, `${status} ${k}`);
      assert.match(r.headers['content-security-policy'], CSP);
      if (r.text !== 'let a;') assert.equal(r.headers['cache-control'], 'no-store');
    }
  }
  const broken = await raw('NONSENSE\r\n\r\n');
  assert.match(broken, /^HTTP\/1.1 400 [^]*Content-Security-Policy: default-src 'none'[^]*bad_request/);
});
