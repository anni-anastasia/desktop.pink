import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createAuth, SCRYPT } from './auth.mjs';
import { createAuthFile } from './auth-file.mjs';
import { createHttpServer } from './http.mjs';
import { codeAt, stepOf } from './totp.mjs';

const CHEAP = { N: 16, r: 8, p: 1 };
const OWN = 'my own long password';
const HOUR = 3_600_000;
const cleanup = [];
after(async () => { for (const f of cleanup) await f(); });

async function setup({ trustProxy = true, dataDir } = {}) {
  const t = { time: 1_800_000_000_000, logs: [] };
  t.dir = dataDir ?? await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-auth-'));
  t.file = path.join(t.dir, 'auth.json');
  const log = (...a) => t.logs.push(a.join(' '));
  t.create = (o) => createAuth({ dataDir: t.dir, trustProxy, log, now: () => t.time, scrypt: CHEAP, ...o });
  t.auth = t.create();
  t.first = await t.auth.init();
  const server = createHttpServer({ config: { uiDir: t.dir }, routes: t.auth.routes, auth: t.auth, log });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const { port } = server.address();
  cleanup.push(async () => {
    server.closeAllConnections();
    await new Promise((r) => { server.close(r); });
    await fs.rm(t.dir, { recursive: true, force: true });
  });
  t.state = async () => JSON.parse(await fs.readFile(t.file, 'utf8'));
  // A browser: keeps its cookies.
  t.browser = (address = '192.0.2.1') => {
    const jar = {};
    let key = '';
    const call = (method, url, body, headers = {}) => new Promise((resolve, reject) => {
      const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      const text = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request({
        port, host: '127.0.0.1', method, path: url, agent: false,
        headers: {
          Origin: `http://127.0.0.1:${port}`, 'X-Forwarded-For': address, ...(cookie && { Cookie: cookie }), 'X-Session-Key': key,
          ...(text && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) }), ...headers,
        },
      }, (res) => {
        let got = '';
        res.on('data', (d) => { got += d; }).on('end', () => {
          const set = res.headers['set-cookie'] ?? [];
          for (const c of set) {
            const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
            if (v) jar[k] = v;
            else delete jar[k];
          }
          const json = got ? JSON.parse(got) : undefined;
          if (json?.key) {
            key = json.key;
            delete json.key;
          }
          resolve({ status: res.statusCode, body: json, code: json?.error?.code, retryAfter: json?.error?.details?.retryAfter, set });
        });
      }).on('error', reject);
      req.end(text);
    });
    return {
      jar,
      get key() { return key; },
      set key(value) { key = value; },
      get: (url, headers) => call('GET', url, undefined, headers),
      post: (url, body, headers) => call('POST', url, body, headers),
      login: (password, code, headers) => call('POST', '/api/login', { password, code }, headers),
    };
  };
  t.ready = async () => {
    const b = t.browser();
    assert.equal((await b.login(t.first)).status, 200);
    assert.equal((await b.post('/api/password', { current: t.first, next: OWN })).status, 200);
    return b;
  };
  t.code = (secret, d = 0) => codeAt(secret, stepOf(t.time) + d);
  t.with2fa = async () => {
    const b = await t.ready();
    const { body: { secret } } = await b.post('/api/2fa/setup', { password: OWN });
    const { body: { recoveryCodes } } = await b.post('/api/2fa/enable', { code: t.code(secret) });
    t.time += 60_000;
    return { b, secret, recoveryCodes };
  };
  return t;
}
const status = (r) => [r.status, r.code];

test('First start: random password, strong hash, private file', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-auth-'));
  cleanup.push(() => fs.rm(dir, { recursive: true, force: true }));
  const dataDir = path.join(dir, 'new');
  const auth = createAuth({ dataDir });
  const password = await auth.init();
  assert.match(password, /^([a-hjkmnp-z2-9]{4}-){5}[a-hjkmnp-z2-9]{4}$/);
  assert.equal(await auth.init(), null);
  assert.equal(await createAuth({ dataDir }).init(), null);
  const text = await fs.readFile(path.join(dataDir, 'auth.json'), 'utf8');
  assert.ok(!text.includes(password));
  const { N, r, p } = JSON.parse(text).password;
  assert.deepEqual({ N, r, p }, { ...SCRYPT });
  assert.ok(N * r * p >= 2 ** 20);
  assert.equal((await fs.stat(path.join(dataDir, 'auth.json'))).mode & 0o777, 0o600);
  assert.deepEqual(await fs.readdir(dataDir), ['auth.json', 'auth.reserve']);
});

test('Two processes that start together create one password', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-auth-'));
  cleanup.push(() => fs.rm(dataDir, { recursive: true, force: true }));
  const all = await Promise.all(Array.from({ length: 5 }, () => createAuth({ dataDir, scrypt: CHEAP }).init()));
  assert.equal(all.filter(Boolean).length, 1);
});

test('The first password must be changed', async () => {
  const t = await setup();
  const b = t.browser();
  assert.deepEqual((await b.get('/api/session')).body, { state: 'login', secure: true });
  assert.deepEqual(status(await b.get('/api/security')), [401, 'login']);
  const r = await b.login(t.first);
  assert.deepEqual(r.body, { state: 'change-password', secure: true, twoFactor: false });
  for (const url of ['/api/2fa/setup', '/api/sessions/end']) assert.deepEqual(status(await b.post(url, { password: t.first })), [403, 'change_password']);
  assert.equal((await b.get('/api/security')).code, 'change_password');
  assert.equal((await b.get('/api/session')).body.state, 'change-password');

  const change = (current, next) => b.post('/api/password', { current, next });
  assert.deepEqual(status(await change(t.first, 'short')), [400, 'weak_password']);
  assert.deepEqual(status(await change(t.first, '😀'.repeat(6))), [400, 'weak_password']);
  assert.deepEqual(status(await change(t.first, t.first)), [400, 'weak_password']);
  assert.deepEqual(status(await change('wrong', OWN)), [403, 'wrong_password']);
  const token = b.jar.desktop_pink_admin;
  const { key } = b;
  assert.equal((await change(t.first, OWN)).body.state, 'ok');
  assert.notEqual(b.key, key);
  assert.notEqual(b.jar.desktop_pink_admin, token);
  assert.deepEqual((await b.get('/api/security')).body, { twoFactor: false, recoveryCodesLeft: 0, sessions: 1 });

  const other = t.browser();
  other.jar.desktop_pink_admin = token;
  other.key = key;
  assert.equal((await other.get('/api/session')).body.state, 'login');
  assert.deepEqual(status(await other.login(t.first)), [401, 'wrong_password']);
  assert.equal((await other.login(OWN)).body.state, 'ok');
  const all = `${t.logs.join('\n')}${await fs.readFile(t.file, 'utf8')}`;
  for (const secret of [t.first, OWN, token, b.jar.desktop_pink_admin, key, b.key]) assert.ok(!all.includes(secret));
});

test('Cookies', async () => {
  const t = await setup();
  const plain = await t.browser().login(t.first);
  assert.match(plain.set[0], /^desktop_pink_admin=[\w-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=604800$/);
  const b = t.browser();
  const port = (await b.login(t.first, undefined, { 'X-Forwarded-Proto': 'https' })).code;
  assert.equal(port, 'bad_origin'); // http origin behind an https proxy
  const secure = await b.login(t.first, undefined, { 'X-Forwarded-Proto': 'https', Origin: 'https://a.example', Host: 'a.example' });
  assert.equal(secure.body.secure, true);
  for (const c of secure.set) assert.match(c, /; Secure$/);
  assert.equal((await t.browser().get('/api/session', { Host: 'a.example' })).body.secure, false);
  // Another service on the same host has set a cookie with the same name.
  const token = b.jar.desktop_pink_admin;
  assert.equal((await t.browser().get('/api/session', { Cookie: `${'desktop_pink_admin=x; '.repeat(100)}desktop_pink_admin=${token}`, 'X-Session-Key': b.key })).body.state, 'change-password');
});

test('A stolen cookie is not enough', async () => {
  const t = await setup();
  const b = await t.ready();
  const thief = t.browser();
  Object.assign(thief.jar, b.jar);
  for (const key of ['', 'x', b.jar.desktop_pink_admin]) {
    thief.key = key;
    assert.equal((await thief.get('/api/session')).body.state, 'login');
    assert.deepEqual(status(await thief.get('/api/security')), [401, 'login']);
    assert.deepEqual(status(await thief.post('/api/logout')), [401, 'login']);
  }
  const req = { headers: { cookie: `desktop_pink_admin=${b.jar.desktop_pink_admin}` } };
  assert.equal(await t.auth.session(req), null);
  assert.equal((await t.auth.session(req, { cookieOnly: true })).state, 'ok', 'for images');
});

test('The printed password always works, no matter how many others are trying', async () => {
  const t = await setup();
  const attack = async () => {
    for (let i = 0; i < 30; i++) await t.browser(`198.51.100.${i}`).login('wrong');
    for (let i = 0; i < 8; i++) await t.browser().login('wrong');
    assert.equal((await t.browser().login('wrong')).status, 429);
  };
  await attack();
  await t.ready();
  await attack();
  assert.equal((await t.browser().login(OWN)).status, 429, 'an own password has a limit');
  assert.equal((await t.browser().login(t.first)).status, 429, 'the old one too');
  const password = await t.create().resetPassword();
  assert.equal((await t.browser().login(password)).status, 200);
  assert.equal((await t.browser().login('wrong')).status, 429);
});

test('Login on a full disk', async () => {
  const t = await setup();
  await t.ready();
  const reserve = path.join(t.dir, 'auth.reserve');
  let more = false; // the reserve is not enough either
  const open = async (file, ...rest) => {
    if (more || await fs.stat(reserve).catch(() => null)) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    return fs.open(file, ...rest);
  };
  const auth = t.create({ open });
  const login = () => auth.routes.find((r) => r.path === '/api/login').handler({
    req: { headers: { host: 'a' }, socket: {} }, res: { setHeader() {} }, body: { password: OWN },
  });
  assert.equal((await login()).state, 'ok');
  await assert.rejects(fs.stat(reserve));
  more = true;
  await assert.rejects(login(), { status: 507, code: 'no_space' });
  await t.create().init();
  assert.equal((await fs.stat(reserve)).size, 1024 * 1024, 'taken again at the next start');
});

test('Wrong input is refused', async () => {
  const t = await setup();
  const b = t.browser();
  for (const body of [{}, { password: 1 }, { password: ['a'] }, { password: 'x'.repeat(2000) }, { password: 'a', code: {} }]) {
    assert.deepEqual(status(await b.post('/api/login', body)), [400, 'bad_request']);
  }
  assert.equal((await b.login('wrong')).code, 'wrong_password');
});

test('Logging in again replaces the session, logout and "end others" end them', async () => {
  const t = await setup();
  const b = await t.ready();
  const old = b.jar.desktop_pink_admin;
  await b.login(OWN);
  assert.notEqual(b.jar.desktop_pink_admin, old);
  assert.equal((await b.get('/api/security')).body.sessions, 1);
  const c = t.browser();
  await c.login(OWN);
  assert.equal((await b.get('/api/security')).body.sessions, 2);
  assert.equal((await b.post('/api/sessions/end')).status, 204);
  assert.equal((await c.get('/api/session')).body.state, 'login');
  const token = b.jar.desktop_pink_admin;
  assert.equal((await b.post('/api/logout')).status, 204);
  assert.equal(b.jar.desktop_pink_admin, undefined);
  b.jar.desktop_pink_admin = token;
  assert.deepEqual(status(await b.post('/api/logout')), [401, 'login']);
  for (let i = 0; i < 25; i++) await t.browser().login(OWN);
  assert.equal((await t.state()).sessions.length, 20);
});

test('Sessions end after 12 hours without use and after 7 days, and survive a restart', async () => {
  const t = await setup();
  const b = await t.ready();
  const again = await setup({ dataDir: t.dir });
  again.time = t.time;
  assert.equal(again.first, null);
  const other = again.browser();
  Object.assign(other.jar, b.jar);
  other.key = b.key;
  assert.equal((await other.get('/api/session')).body.state, 'ok');

  const before = await fs.readFile(t.file, 'utf8');
  t.time += 60_000;
  await b.get('/api/session');
  assert.equal(await fs.readFile(t.file, 'utf8'), before, 'not written on every request');
  for (let i = 0; i < 15; i++) {
    t.time += 11 * HOUR;
    assert.equal((await b.get('/api/session')).body.state, 'ok');
  }
  t.time += 4 * HOUR; // 169 hours
  assert.equal((await b.get('/api/session')).body.state, 'login');
  await b.login(OWN);
  t.time += 12 * HOUR;
  assert.equal((await b.get('/api/security')).status, 401);
});

test('Limit for each address', async () => {
  const t = await setup();
  await t.ready();
  const b = t.browser();
  for (let i = 0; i < 6; i++) assert.equal((await b.login('wrong')).status, 401);
  const r = await b.login(OWN);
  assert.deepEqual([...status(r), r.retryAfter], [429, 'too_many', 1]);
  assert.equal((await t.browser('192.0.2.2').login(OWN)).status, 200);
  t.time += 1000;
  let longest = 0;
  for (let i = 0; i < 20; i++) {
    assert.equal((await b.login('wrong')).status, 401);
    const { retryAfter } = await b.login('wrong');
    longest = Math.max(longest, retryAfter);
    t.time += retryAfter * 1000;
  }
  assert.equal(longest, 900);
  assert.equal((await b.login(OWN)).status, 200);
});

test('Parallel attempts cannot slip through', async () => {
  const t = await setup();
  const all = await Promise.all(Array.from({ length: 40 }, () => t.browser().login('wrong')));
  assert.equal(all.filter((r) => r.status === 401).length, 6);
  assert.equal(all.filter((r) => r.status === 429).length, 34);
});

test('Many addresses are slowed down together, but not a browser that is known', async () => {
  const t = await setup();
  const b = await t.ready();
  await b.post('/api/logout');
  const attack = async (n) => {
    let failed = 0;
    for (let i = 0; i < n; i++) if ((await t.browser(`2001:db8:${n}:${i}::1`).login('wrong')).status === 401) failed++;
    return failed;
  };
  assert.equal(await attack(60), 21);
  const stranger = await t.browser('192.0.2.50').login(OWN);
  assert.equal(stranger.status, 429);
  assert.equal((await b.login(OWN)).status, 200);
  // The own limit of a known browser. An invented device does not count.
  await b.post('/api/logout');
  for (let i = 0; i < 6; i++) assert.equal((await b.login('wrong')).status, 401);
  assert.equal((await b.login('wrong')).status, 429);
  const fake = t.browser('192.0.2.51');
  fake.jar.desktop_pink_device = `${b.jar.desktop_pink_device.split('.')[0]}x.${b.jar.desktop_pink_device.split('.')[1]}`;
  assert.equal((await fake.login(OWN)).status, 429);
  for (let i = 0; i < 50; i++) {
    t.time += 30_000;
    assert.ok(await attack(3) <= 1);
  }
  t.time += 30_000;
  assert.equal((await t.browser('192.0.2.50').login(OWN)).status, 200, 'the waiting time has a limit');
});

test('X-Forwarded-For only counts with trustProxy', async () => {
  const t = await setup({ trustProxy: false });
  await t.ready();
  for (let i = 0; i < 6; i++) await t.browser(`192.0.2.${i}`).login('wrong');
  assert.equal((await t.browser('192.0.2.99').login(OWN)).status, 429);
});

test('2FA: setup, login, recovery codes, disable', async () => {
  const t = await setup();
  const b = await t.ready();
  const other = t.browser();
  await other.login(OWN);
  assert.deepEqual(status(await b.post('/api/2fa/enable', { code: '123456' })), [409, 'setup_expired']);
  assert.deepEqual(status(await b.post('/api/2fa/disable', { password: OWN, code: '123456' })), [409, 'not_enabled']);
  assert.deepEqual(status(await b.post('/api/2fa/setup', { password: 'wrong' })), [403, 'wrong_password']);
  const late = (await b.post('/api/2fa/setup', { password: OWN })).body.secret;
  t.time += 11 * 60_000;
  assert.equal((await b.post('/api/2fa/enable', { code: t.code(late) })).code, 'setup_expired');
  const { body } = await b.post('/api/2fa/setup', { password: OWN });
  assert.ok(body.uri.includes(body.secret));
  assert.equal((await b.get('/api/security')).body.twoFactor, false);
  assert.deepEqual(status(await b.post('/api/2fa/enable', { code: t.code(body.secret, 5) })), [403, 'wrong_code']);
  assert.equal((await other.post('/api/2fa/enable', { code: t.code(body.secret) })).code, 'setup_expired');
  const { body: { recoveryCodes } } = await b.post('/api/2fa/enable', { code: t.code(body.secret) });
  assert.equal(new Set(recoveryCodes).size, 10);
  assert.equal((await other.get('/api/session')).body.state, 'login');
  assert.deepEqual((await b.get('/api/security')).body, { twoFactor: true, recoveryCodesLeft: 10, sessions: 1 });
  assert.deepEqual(status(await b.post('/api/2fa/setup', { password: OWN })), [409, 'already_enabled']);
  assert.ok(!(await fs.readFile(t.file, 'utf8')).includes(recoveryCodes[0]));

  assert.deepEqual(status(await other.login(OWN)), [401, 'code_required']);
  assert.deepEqual(status(await other.login('wrong')), [401, 'wrong_password']);
  assert.deepEqual(status(await other.login(OWN, t.code(body.secret))), [401, 'wrong_code'], 'was used by enable');
  t.time += 60_000;
  assert.equal((await other.login(OWN, t.code(body.secret))).body.twoFactor, true);
  assert.equal((await t.browser('192.0.2.3').login(OWN, t.code(body.secret))).code, 'wrong_code', 'works only once');
  assert.equal((await t.browser('192.0.2.3').login(OWN, ` ${recoveryCodes[0].toUpperCase().replaceAll('-', ' ')}`)).status, 200);
  assert.equal((await t.browser('192.0.2.3').login(OWN, recoveryCodes[0])).code, 'wrong_code');
  assert.equal((await b.get('/api/security')).body.recoveryCodesLeft, 9);

  assert.deepEqual(status(await b.post('/api/2fa/recovery', { password: OWN })), [403, 'code_required']);
  t.time += 60_000;
  const fresh = (await b.post('/api/2fa/recovery', { password: OWN, code: t.code(body.secret) })).body.recoveryCodes;
  assert.equal(fresh.length, 10);
  assert.equal((await t.browser('192.0.2.4').login(OWN, recoveryCodes[1])).code, 'wrong_code');
  assert.deepEqual(status(await b.post('/api/2fa/disable', { password: 'wrong', code: fresh[0] })), [403, 'wrong_password']);
  assert.equal((await b.post('/api/2fa/disable', { password: OWN, code: fresh[0] })).status, 204);
  assert.deepEqual((await b.get('/api/security')).body, { twoFactor: false, recoveryCodesLeft: 0, sessions: 1 });
  assert.equal((await t.browser().login(OWN)).status, 200);
});

test('A code works only once, also in parallel', async () => {
  const t = await setup();
  const { secret, recoveryCodes } = await t.with2fa();
  for (const code of [t.code(secret), recoveryCodes[3]]) {
    const all = await Promise.all([1, 2, 3, 4].map((n) => t.browser(`198.51.100.${n}`).login(OWN, code)));
    assert.deepEqual(all.map((r) => r.status).sort(), [200, 401, 401, 401]);
  }
  // Two servers on the same folder share the used codes, too.
  const second = await setup({ dataDir: t.dir });
  second.time = t.time;
  const pair = await Promise.all([t, second].map((x) => x.browser('198.51.100.9').login(OWN, recoveryCodes[4])));
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 401]);
});

test('Codes cannot be guessed inside a session, also not with the password', async () => {
  const t = await setup();
  const { b } = await t.with2fa();
  let refused = 0;
  let checked = 0;
  for (let i = 0; i < 12; i++) {
    const r = await b.post('/api/2fa/disable', { password: OWN, code: '000000' });
    if (r.status === 429) refused++;
    else checked++;
    // Successful answers in between must not start the counter again.
    await b.post('/api/2fa/disable', { password: OWN });
    await b.post('/api/password', { current: i % 2 ? `${OWN}!` : OWN, next: i % 2 ? OWN : `${OWN}!` });
    if (i % 2 === 0) await b.post('/api/password', { current: `${OWN}!`, next: OWN });
  }
  assert.ok(checked <= 6 && refused >= 6, `${checked} checked`);
});

test('reset-password from another process', async () => {
  const t = await setup();
  const { b } = await t.with2fa();
  const password = await t.create().resetPassword();
  assert.equal((await b.get('/api/session')).body.state, 'login');
  assert.equal((await b.get('/api/security')).status, 401);
  assert.equal((await b.login(OWN)).code, 'wrong_password');
  assert.deepEqual((await b.login(password)).body, { state: 'change-password', secure: true, twoFactor: false });
  assert.equal(await t.create().init(), null);
});

test('A reset during a login or a change is not overwritten', async () => {
  const t = await setup();
  for (let i = 0; i < 10; i++) {
    const b = t.browser(`203.0.113.${i}`);
    const old = await t.create().resetPassword();
    await b.login(old);
    const [, , password] = await Promise.all([
      b.post('/api/password', { current: old, next: OWN }), t.browser(`203.0.113.${i + 100}`).login(old), t.create().resetPassword(),
    ]);
    const { sessions, mustChange } = await t.state();
    assert.deepEqual([sessions, mustChange], [[], true]);
    assert.equal((await t.browser(`203.0.113.${i + 200}`).login(password)).status, 200);
  }
});

test('A damaged or missing file locks the panel and never creates a password', async () => {
  const t = await setup();
  const b = await t.ready();
  const good = await t.state();
  const damaged = ['', '{', 'null', '[]', '{}', JSON.stringify(good).slice(0, -20), JSON.stringify({ ...good, password: { ...good.password, hash: '' } }),
    JSON.stringify({ ...good, password: { ...good.password, N: 2 ** 40 } }), JSON.stringify({ ...good, totp: undefined }), JSON.stringify({ ...good, totp: { secret: '' } })];
  for (const text of damaged) {
    await fs.writeFile(t.file, text);
    await assert.rejects(t.create().init(), /is damaged.*reset-password/);
    assert.deepEqual(status(await b.get('/api/security')), [500, 'internal']);
    assert.deepEqual(status(await b.login(OWN)), [500, 'internal']);
    assert.equal(await fs.readFile(t.file, 'utf8'), text);
  }
  assert.match(t.logs.join('\n'), /is damaged/);
  await fs.rm(t.file);
  assert.equal((await b.login(OWN)).status, 500);
  await assert.rejects(fs.stat(t.file));
  const password = await t.create().resetPassword();
  assert.equal((await b.login(password)).status, 200);
});

test('A lock that was left behind is removed, one in use is respected', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-auth-'));
  cleanup.push(() => fs.rm(dataDir, { recursive: true, force: true }));
  await createAuth({ dataDir, scrypt: CHEAP }).init();
  const lock = path.join(dataDir, 'auth.lock');
  await fs.writeFile(lock, 'crashed');
  // Long enough for a slow disk: a lock that is in use must not look old.
  const files = [1, 2, 3].map(() => createAuthFile({ dataDir, lockStale: 2000 }));
  await Promise.all(files.flatMap((f) => [1, 2, 3, 4].map(() => f.change((s) => { s.recovery.push('0'.repeat(64)); }))));
  assert.equal((await files[0].read()).recovery.length, 12);
  assert.deepEqual(await fs.readdir(dataDir), ['auth.json', 'auth.reserve']);

  await fs.writeFile(lock, 'busy');
  let done = false;
  const change = createAuthFile({ dataDir }).change(() => {}).then(() => { done = true; });
  await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(done, false);
  await fs.rm(lock);
  await change;
});

test('Two that wait for the same old lock never move the new one', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-auth-'));
  cleanup.push(() => fs.rm(dataDir, { recursive: true, force: true }));
  await createAuth({ dataDir, scrypt: CHEAP }).init();
  const lock = path.join(dataDir, 'auth.lock');
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  await fs.writeFile(lock, 'crashed');
  // The second one is slow: it has seen the old lock, but moves what is there after the first one got the new lock.
  const { rename } = fs;
  let moves = 0;
  t.mock.method(fs, 'rename', async (from, to) => {
    if (from !== lock) return rename(from, to);
    const slow = ++moves > 1;
    await wait(slow ? 200 : 50);
    await rename(from, to);
    if (slow) await wait(400);
  });
  await Promise.all([1, 2].map(() => createAuthFile({ dataDir, lockStale: 1000 }).change(async (s) => {
    s.recovery.push('0'.repeat(64));
    await wait(300);
  })));
  assert.equal(moves, 1);
  assert.equal((await createAuthFile({ dataDir }).read()).recovery.length, 2);
  assert.deepEqual(await fs.readdir(dataDir), ['auth.json', 'auth.reserve']);
});

test('A crash while an old lock is removed does not lock the panel forever', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-auth-'));
  cleanup.push(() => fs.rm(dataDir, { recursive: true, force: true }));
  await createAuth({ dataDir, scrypt: CHEAP }).init();
  await fs.writeFile(path.join(dataDir, 'auth.lock'), 'crashed');
  const claim = `auth.lock.${createHash('sha256').update('crashed').digest('hex').slice(0, 12)}.tmp`;
  await fs.writeFile(path.join(dataDir, claim), '');
  await createAuthFile({ dataDir, lockStale: 200 }).change((s) => { s.recovery.push('0'.repeat(64)); });
  assert.deepEqual(await fs.readdir(dataDir), ['auth.json', 'auth.reserve']);
});
