// The HTTP server: routes, JSON, static files and all rules that protect them. See admin/CONTRACT.md.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { ApiError } from './errors.mjs';
import { isHttps } from './request.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
};

const DEFAULTS = {
  body: 5 * 1024 * 1024,
  bodyTime: 120_000, // for a whole JSON body
  // Without a login. Otherwise anybody could fill the memory.
  publicBody: 8 * 1024,
  publicBodyTime: 10_000,
  connections: 1000,
  linger: 30_000, // how long the rest of a rejected body is read
  headers: 30_000,
  idle: 10 * 60_000, // without a single byte in any direction
};

const securityHeaders = (nonce) => ({
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self' 'nonce-${nonce}'; img-src 'self' blob:; `
    + "media-src 'self' blob:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex',
  'Cache-Control': 'no-store',
});
const newNonce = () => randomBytes(18).toString('base64');

const errorText = (code, message, details) => JSON.stringify({ error: { code, message, details } });
const safeMethod = (method) => method === 'GET' || method === 'HEAD';
const hasBody = (req) => req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;

// The client is gone, so there is nobody to answer and nothing to log.
class Disconnected extends Error {}

/* ---------- Address ---------- */

function decode(part) {
  let text;
  try {
    text = decodeURIComponent(part);
  } catch {
    throw new ApiError(400, 'bad_url', 'The address is not valid');
  }
  // No name in the API or in uiDir contains these, but they are useful for leaving a folder.
  if (text === '.' || text === '..' || /[/\\\u0000-\u001f\u007f]/.test(text)) throw new ApiError(400, 'bad_url', 'The address is not valid');
  return text;
}

function parseUrl(url) {
  const [address, ...rest] = url.split('#')[0].split('?');
  if (!address.startsWith('/')) throw new ApiError(400, 'bad_url', 'The address is not valid');
  return { address, parts: address.slice(1).split('/').map(decode), query: new URLSearchParams(rest.join('?')) };
}

/* ---------- Routes ---------- */

function compile(routes) {
  const seen = new Set();
  return routes.map((route) => {
    const parts = route.path.slice(1).split('/');
    const key = `${route.method} ${parts.map((p) => (p.startsWith(':') ? ':' : p)).join('/')}`;
    if (!route.path.startsWith('/api/') || seen.has(key)) throw new Error(`Route ${route.method} ${route.path} is not possible or exists twice`);
    seen.add(key);
    return { route, parts, order: parts.map((p) => (p.startsWith(':') ? '1' : '0')).join('') };
  }).sort((a, b) => (a.order < b.order ? -1 : 1)); // fixed names win over parameters
}

function findRoute(table, method, parts) {
  const fits = table.filter((r) => r.parts.length === parts.length
    && r.parts.every((p, i) => (p.startsWith(':') ? parts[i] !== '' : p === parts[i])));
  if (!fits.length) throw new ApiError(404, 'not_found', 'Not found');
  const hit = fits.find((r) => r.route.method === method) ?? (method === 'HEAD' && fits.find((r) => r.route.method === 'GET'));
  if (!hit) {
    const allowed = new Set(fits.map((r) => r.route.method));
    if (allowed.has('GET')) allowed.add('HEAD');
    throw Object.assign(new ApiError(405, 'method_not_allowed', 'Method not allowed'), { allow: [...allowed].join(', ') });
  }
  const names = hit.parts.map((p, i) => [p, parts[i]]).filter(([p]) => p.startsWith(':'));
  return { route: hit.route, params: Object.fromEntries(names.map(([p, v]) => [p.slice(1), v])) };
}

// Cookies are shared between the ports of a host and SameSite ignores ports, so this check stops pages of other services.
// Their servers can invent an origin, against them there is the key of the session, see auth.mjs.
function checkOrigin(req) {
  const [, scheme, host] = /^(https?):\/\/([^/]+)$/i.exec(req.headers.origin ?? '') ?? [];
  const same = host !== undefined && host.toLowerCase() === req.headers.host.toLowerCase();
  if (!same || (isHttps(req) && scheme.toLowerCase() !== 'https')) {
    throw new ApiError(403, 'bad_origin', 'The request does not come from the admin panel');
  }
}

/* ---------- JSON body ---------- */

function readBody(req, limits) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const tooLarge = () => new ApiError(413, 'too_large', 'The request is too large');
    const done = (error) => {
      clearTimeout(timer);
      req.off('data', onData).off('end', onEnd).off('close', onClose);
      if (error) reject(error);
      else resolve(Buffer.concat(chunks));
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > limits.body) done(tooLarge());
      else chunks.push(chunk);
    };
    const onEnd = () => done();
    const onClose = () => done(new Disconnected());
    const timer = setTimeout(() => done(new ApiError(408, 'timeout', 'The request took too long')), limits.bodyTime);
    if (Number(req.headers['content-length'] ?? 0) > limits.body) done(tooLarge());
    else if (req.destroyed) done(new Disconnected());
    else req.on('data', onData).on('end', onEnd).on('close', onClose);
  });
}

async function readJson(req, res, limits) {
  // Handlers can always take "body" apart, also when nothing was sent.
  if (!hasBody(req)) return {};
  if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw new ApiError(415, 'unsupported_type', 'The request must be application/json');
  }
  if (req.waits && Number(req.headers['content-length'] ?? 0) <= limits.body) res.writeContinue();
  const bytes = await readBody(req, limits);
  let body;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { /* the check below answers */ }
  if (body === null || typeof body !== 'object') throw new ApiError(400, 'bad_json', 'The request is not valid JSON');
  return body;
}

/* ---------- Server ---------- */

// "limits" is only there for tests.
export function createHttpServer({ config, routes, auth, log, limits: own }) {
  const limits = { ...DEFAULTS, ...own };
  const table = compile(routes);
  const closing = new WeakSet(); // sockets that get no further answer
  const current = new WeakMap(); // socket → its answer

  // Ends the answer. If the client is still sending, it already gets everything, but the connection stays open
  // until the rest was read and thrown away. Closing it at once would reset it, and the answer would be lost.
  function send(req, res, socket, status, headers, body = '') {
    if (res.headersSent || socket.destroyed) {
      socket.destroy();
      return;
    }
    const rest = hasBody(req) && !req.complete;
    if (rest) {
      closing.add(socket);
      res.setHeader('Connection', 'close');
    }
    if (status !== 204) res.setHeader('Content-Length', Buffer.byteLength(body));
    res.writeHead(status, headers);
    if (!rest || !body || req.method === 'HEAD') {
      if (rest) req.resume();
      res.end(body);
      return;
    }
    res.write(body);
    if (req.destroyed) {
      // pipeline() destroys the request when writing failed. This lets Node read on and drop the data.
      req._dumped = true;
      req.socket = socket;
      req._read(0);
    } else req.resume();
    const end = Date.now() + limits.linger;
    const timer = setInterval(() => {
      if (!req.complete && Date.now() < end && !socket.destroyed) return;
      clearInterval(timer);
      res.end();
    }, 25);
  }

  const sendJson = (req, res, socket, status, text) =>
    send(req, res, socket, status, { 'Content-Type': 'application/json; charset=utf-8' }, text);

  async function api(req, res, socket, { parts, query }) {
    const { route, params } = findRoute(table, req.method, parts);
    let session = null;
    if (!route.public) {
      session = await auth.session(req, { cookieOnly: route.cookieOnly === true && safeMethod(req.method) });
      if (!session) throw new ApiError(401, 'login', 'Log in first');
      if (session.state === 'change-password' && !['/api/password', '/api/logout'].includes(route.path)) {
        throw new ApiError(403, 'change_password', 'Choose your own password first');
      }
    }
    let body;
    if (route.raw) {
      if (req.waits) res.writeContinue();
    } else if (!safeMethod(req.method)) body = await readJson(req, res, route.public ? { body: limits.publicBody, bodyTime: limits.publicBodyTime } : limits);
    const lang = req.headers['x-lang'] === 'de' ? 'de' : 'en';
    const result = await route.handler({ req, res, params, query, body, lang, session });
    if (result === res) return;
    if (result === undefined) send(req, res, socket, 204);
    else sendJson(req, res, socket, 200, JSON.stringify(result));
  }

  async function sendIndex(req, res, socket, root, nonce) {
    let html;
    try {
      html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e;
      send(req, res, socket, 503, { 'Content-Type': 'text/plain; charset=utf-8' },
        'The interface of the admin panel was not built yet. Run "npm run build:admin" and reload this page.\n');
      return;
    }
    send(req, res, socket, 200, { 'Content-Type': TYPES['.html'] }, html.replaceAll('__NONCE__', nonce));
  }

  // The real path of a file in uiDir, or null. Links that lead out of it do not count.
  async function findFile(root, parts) {
    try {
      const base = await fs.realpath(root);
      const file = await fs.realpath(path.join(base, ...parts));
      return file.startsWith(base + path.sep) && (await fs.stat(file)).isFile() ? { file, base } : null;
    } catch (e) {
      if (['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG', 'EACCES'].includes(e.code)) return null;
      throw e;
    }
  }

  async function page(req, res, socket, parts, nonce) {
    if (!safeMethod(req.method)) {
      throw Object.assign(new ApiError(405, 'method_not_allowed', 'Method not allowed'), { allow: 'GET, HEAD' });
    }
    const found = await findFile(config.uiDir, parts);
    const asset = parts[0] === 'assets';
    if (!found && asset) throw new ApiError(404, 'not_found', 'Not found');
    if (!found || found.file === path.join(found.base, 'index.html')) return sendIndex(req, res, socket, config.uiDir, nonce);
    const handle = await fs.open(found.file);
    try {
      const { size } = await handle.stat();
      res.setHeader('Content-Type', TYPES[path.extname(found.file).toLowerCase()] ?? 'application/octet-stream');
      // The names in assets/ contain a hash of the content.
      if (asset) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      if (req.method === 'HEAD' || size === 0) return send(req, res, socket, 200, { 'Content-Length': size });
      res.writeHead(200, { 'Content-Length': size });
      await pipeline(handle.createReadStream({ end: size - 1, autoClose: false }), res);
    } finally {
      await handle.close();
    }
  }

  function sendError(req, res, socket, error, name) {
    if (error instanceof Disconnected) return;
    const known = error instanceof ApiError;
    const gone = socket.destroyed || res.destroyed;
    if (!known && !(gone && /^(ABORT_ERR|ERR_STREAM_|ECONNRESET|EPIPE)/.test(error?.code ?? ''))) log(`${name}: ${error?.stack ?? error}`);
    if (gone) return;
    if (!res.headersSent) {
      // A handler can have prepared headers for a file.
      for (const h of ['Content-Length', 'Content-Range', 'Content-Disposition', 'Content-Encoding', 'ETag', 'Last-Modified']) res.removeHeader(h);
      res.setHeader('Cache-Control', 'no-store');
      if (error?.allow) res.setHeader('Allow', error.allow);
      if (known && error.details?.retryAfter) res.setHeader('Retry-After', error.details.retryAfter);
    }
    sendJson(req, res, socket, known ? error.status : 500,
      known ? errorText(error.code, error.message, error.details) : errorText('internal', 'Internal error'));
  }

  async function handle(req, res) {
    const { socket } = req;
    // Without a listener, a client that disconnects would end the process.
    req.on('error', () => {});
    res.on('error', () => {});
    if (closing.has(socket)) return;
    current.set(socket, res);
    // For handlers that answer through ctx.res without reading the request to its end.
    res.on('finish', () => {
      if (hasBody(req) && !req.complete) setTimeout(() => { if (!req.complete) socket.destroy(); }, limits.linger).unref();
    });
    const nonce = newNonce();
    for (const [name, value] of Object.entries(securityHeaders(nonce))) res.setHeader(name, value);
    try {
      if (req.headersDistinct.host?.length !== 1 || !req.headers.host) throw new ApiError(400, 'bad_request', 'The Host header is missing');
      if (!safeMethod(req.method)) checkOrigin(req);
      const url = parseUrl(req.url);
      if (url.parts[0] === 'api') await api(req, res, socket, url);
      else await page(req, res, socket, url.parts, nonce);
    } catch (e) {
      try {
        sendError(req, res, socket, e, `${req.method} ${JSON.stringify(req.url.split('?')[0].slice(0, 200))}`);
      } catch (again) {
        log(`Cannot answer: ${again.stack}`);
        socket.destroy();
      }
    }
  }

  const server = http.createServer({
    // The time for a whole request has no limit, because an upload can take hours. Other limits replace it:
    // headers and JSON bodies have their own, and a connection without any traffic ends.
    requestTimeout: 0,
    headersTimeout: limits.headers,
    keepAliveTimeout: 75_000,
    connectionsCheckingInterval: Math.min(limits.headers, 10_000),
    maxHeaderSize: 16 * 1024,
    requireHostHeader: false, // handle() does it, with all headers in the answer
  }, handle);
  server.setTimeout(limits.idle);
  server.maxConnections = limits.connections;

  server.on('checkContinue', (req, res) => {
    req.waits = true;
    handle(req, res);
  });
  server.on('checkExpectation', handle);

  // Requests that Node could not read. There is no response object for them.
  server.on('clientError', (error, socket) => {
    const answer = current.get(socket);
    if (error.code === 'ECONNRESET' || !socket.writable || (answer?.headersSent && !answer.writableFinished)) {
      socket.destroy();
      return;
    }
    const [status, code] = {
      HPE_HEADER_OVERFLOW: [431, 'headers_too_large'],
      ERR_HTTP_REQUEST_TIMEOUT: [408, 'timeout'],
    }[error.code] ?? [400, 'bad_request'];
    const body = errorText(code, http.STATUS_CODES[status]);
    const headers = { ...securityHeaders(newNonce()), 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), Connection: 'close' };
    closing.add(socket);
    socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n${body}`);
    setTimeout(() => socket.destroy(), 1000).unref();
  });

  return server;
}
