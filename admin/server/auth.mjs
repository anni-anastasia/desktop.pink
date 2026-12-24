// Login: one password, optional 2FA, sessions. The routes are described in admin/CONTRACT.md.
import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { createAuthFile } from './auth-file.mjs';
import { ApiError } from './errors.mjs';
import { createLimiter } from './limits.mjs';
import { addressOf, isHttps, isSecure, networkOf } from './request.mjs';
import { findStep, newSecret, otpauth } from './totp.mjs';

// 64 MB for each password.
export const SCRYPT = Object.freeze({ N: 2 ** 16, r: 8, p: 2 });
const PARALLEL = 2;

const COOKIE = 'desktop_pink_admin';
const DEVICE = 'desktop_pink_device';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const IDLE = 12 * 60 * MINUTE;
const MAX_AGE = 7 * DAY;
const TOUCH = 5 * MINUTE;
const SETUP = 10 * MINUTE;
const KEY_HEADER = 'x-session-key';
const MAX_SESSIONS = 20;
const MIN_LENGTH = 12;
const MAX_LENGTH = 1024;

// Without i, l, o, 0 and 1.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const randomText = (groups) => Array.from({ length: groups }, () =>
  Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-');

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const equal = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
// The same letter can be typed in several ways, depending on the keyboard and system.
const normalize = (password) => password.normalize('NFKC');

/* ---------- Password hashes ---------- */

let running = 0;
const waiting = [];

// Only a few at the same time, otherwise login attempts could use up the memory and all threads.
async function derive(password, salt, { N, r, p }) {
  if (running >= PARALLEL) await new Promise((resolve) => { waiting.push(resolve); });
  else running++;
  try {
    return await new Promise((resolve, reject) => {
      scrypt(normalize(password), Buffer.from(salt, 'hex'), 32, { N, r, p, maxmem: 128 * r * (N + p + 2) * 2 },
        (e, key) => (e ? reject(e) : resolve(key.toString('hex'))));
    });
  } finally {
    // The place goes directly to the next one.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

async function hashPassword(password, params) {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: await derive(password, salt, params), N: params.N, r: params.r, p: params.p };
}

const verifyPassword = async (record, password) => equal(await derive(password, record.salt, record), record.hash);

/* ---------- Small helpers ---------- */

// Another service on the same host can set cookies with the same name. All of them are checked, otherwise a few
// invented ones would keep the owner out. The size of the headers is limited.
function cookies(req, name) {
  return (req.headers.cookie ?? '').split(';').map((c) => c.trim())
    .filter((c) => c.startsWith(`${name}=`)).map((c) => c.slice(name.length + 1)).filter(Boolean);
}

const cookie = (req, name, value, seconds, path = '/') =>
  `${name}=${value}; HttpOnly; SameSite=Strict; Path=${path}; Max-Age=${seconds}${isHttps(req) ? '; Secure' : ''}`;

function text(body, key, optional = false) {
  const v = body?.[key];
  if (optional && (v == null || v === '')) return null;
  if (typeof v !== 'string' || v === '' || v.length > MAX_LENGTH) throw new ApiError(400, 'bad_request', `"${key}" must be a text`);
  return v;
}

const newCodes = () => Array.from({ length: 10 }, () => randomText(4));
const hashCode = (code) => sha256(code.toLowerCase().replace(/[\s-]/g, ''));

// Checks a code and uses it up. Call it only inside of file.change(), so that a code cannot work twice.
function useCode(state, code, time) {
  const step = findStep(state.totp.secret, code.replace(/\s/g, ''), time, state.totp.step);
  if (step !== null) {
    state.totp.step = step;
    return true;
  }
  const hash = hashCode(code);
  const left = state.recovery.filter((h) => !equal(h, hash));
  if (left.length === state.recovery.length) return false;
  state.recovery = left;
  return true;
}

/* ---------- Auth ---------- */

// "scrypt", "lockStale" and "open" are only there for tests.
export function createAuth({ dataDir, trustProxy = false, log = () => {}, now = Date.now, scrypt: params = SCRYPT, lockStale, open }) {
  const file = createAuthFile({ dataDir, lockStale, open });
  const single = createLimiter({ free: 5, max: 15 * MINUTE, decay: 15 * MINUTE });
  const together = createLimiter({ free: 20, max: 30_000, decay: MINUTE });
  const setups = new Map(); // id of the session → secret that is not active yet
  const touching = new Set();

  const newState = async (password) => ({
    version: 1,
    password: await hashPassword(password, params),
    mustChange: true,
    deviceKey: randomBytes(32).toString('hex'),
    printed: sha256(password),
    totp: null,
    recovery: [],
    sessions: [],
  });

  async function init() {
    const password = randomText(6);
    return await file.create(() => newState(password)) ? password : null;
  }

  async function resetPassword() {
    const password = randomText(6);
    await file.replace(await newState(password));
    return password;
  }

  /* Sessions */

  const alive = (s) => now() - s.used < IDLE && now() - s.created < MAX_AGE;

  // Browsers send cookies to every port of a host, so another service there gets to know them. The key does not leave the
  // storage of the panel's own address. Only images and media work without it, because they cannot send a header.
  function find(state, req, { cookieOnly = false } = {}) {
    const key = sha256(req.headers[KEY_HEADER] ?? '');
    for (const token of cookies(req, COOKIE)) {
      const hash = sha256(token);
      const s = state.sessions.find((x) => equal(x.hash, hash) && alive(x) && (cookieOnly || equal(x.key, key)));
      if (s) return s;
    }
    return null;
  }

  async function session(req, options) {
    if (!cookies(req, COOKIE).length) return null;
    const state = await file.read();
    const s = find(state, req, options);
    if (!s) return null;
    if (now() - s.used > TOUCH && !touching.has(s.id)) {
      touching.add(s.id);
      try {
        await file.change((fresh) => {
          const same = fresh.sessions.find((x) => x.id === s.id);
          if (same) same.used = now();
        });
      } catch (e) {
        log(`Cannot save the session: ${e.message}`); // a full disk must not end it
      } finally {
        touching.delete(s.id);
      }
    }
    return { id: s.id, state: state.mustChange ? 'change-password' : 'ok', twoFactor: state.totp !== null };
  }

  // The session of this request in a fresh state. It can have ended while the password was checked.
  function own(state, ctx) {
    const s = state.sessions.find((x) => x.id === ctx.session.id && alive(x));
    if (!s) throw new ApiError(401, 'login', 'Log in again');
    return s;
  }

  const endOthers = (state, ctx) => { state.sessions = [own(state, ctx)]; };

  // Gives the session a new token and key. The id stays, because the limits for guessing belong to it.
  function issue(state, id) {
    const token = randomBytes(32).toString('base64url');
    const key = randomBytes(32).toString('base64url');
    const others = state.sessions.filter((s) => s.id !== id && alive(s)).sort((a, b) => b.used - a.used);
    state.sessions = [{ id, hash: sha256(token), key: sha256(key), created: now(), used: now() }, ...others.slice(0, MAX_SESSIONS - 1)];
    return { token, key };
  }

  function answer(ctx, state, key) {
    return {
      key,
      state: state.mustChange ? 'change-password' : 'ok', secure: isSecure(ctx.req), twoFactor: state.totp !== null,
    };
  }

  function sendCookies(ctx, token, deviceKey) {
    ctx.res.setHeader('Set-Cookie', [
      cookie(ctx.req, COOKIE, token, MAX_AGE / 1000),
      cookie(ctx.req, DEVICE, newDevice(deviceKey), 365 * DAY / 1000, '/api/login'),
    ]);
  }

  /* Limits */

  // A browser that was logged in before has its own limit. Otherwise somebody who fails all the time,
  // from many addresses or behind the same proxy, could keep the owner out.
  const sign = (key, id) => createHmac('sha256', Buffer.from(key, 'hex')).update(id).digest('base64url');
  const newDevice = (key) => {
    const id = randomBytes(16).toString('base64url');
    return `${id}.${sign(key, id)}`;
  };
  function knownDevice(state, req) {
    for (const value of cookies(req, DEVICE)) {
      const [id, mac = ''] = value.split('.');
      if (equal(mac, sign(state.deviceKey, id))) return id;
    }
    return null;
  }

  // Counts an attempt as failed until refund() or clear() is called.
  function attempt(key, shared) {
    const time = now();
    const wait = Math.max(single.wait(key, time), shared ? together.wait('all', time) : 0);
    if (wait > 0) {
      throw new ApiError(429, 'too_many', 'Too many attempts, try again later', { retryAfter: Math.ceil(wait / 1000) });
    }
    const undo = [single.take(key, time), ...(shared ? [together.take('all', time)] : [])];
    const refund = () => undo.forEach((f) => f());
    return {
      refund,
      clear() {
        refund();
        single.clear(key);
      },
    };
  }

  // The printed password is random and far too long for guessing, so it needs no limit. That way the owner always gets in
  // with "reset-password", no matter how many others are trying at the same time.
  function attemptLogin(state, req, password) {
    if (state.printed && equal(sha256(password), state.printed)) return { refund() {}, clear() {} };
    const device = knownDevice(state, req);
    return device ? attempt(`device ${device}`, false) : attempt(`address ${networkOf(addressOf(req, trustProxy))}`, true);
  }
  const attemptInside = (ctx) => attempt(`session ${ctx.session.id}`, false);

  const samePassword = (a, b) => a.password.hash === b.password.hash && a.password.salt === b.password.salt;

  // For routes inside a session that need the password and, with 2FA, a code. "change" gets the fresh state.
  async function confirmed(ctx, change) {
    const password = text(ctx.body, 'password');
    const code = text(ctx.body, 'code', true);
    const state = await file.read();
    if (!state.totp) throw new ApiError(409, 'not_enabled', '2FA is not active');
    const tries = attemptInside(ctx);
    if (!await verifyPassword(state.password, password)) throw new ApiError(403, 'wrong_password', 'Wrong password');
    if (!code) {
      tries.refund();
      throw new ApiError(403, 'code_required', 'A code is required');
    }
    const result = await file.change((fresh) => {
      own(fresh, ctx);
      if (!samePassword(state, fresh)) throw new ApiError(403, 'wrong_password', 'Wrong password');
      if (!fresh.totp) throw new ApiError(409, 'not_enabled', '2FA is not active');
      if (!useCode(fresh, code, now())) throw new ApiError(403, 'wrong_code', 'Wrong code');
      return change(fresh);
    });
    tries.clear();
    return result;
  }

  /* Routes */

  async function login(ctx) {
    const { req } = ctx;
    const password = text(ctx.body, 'password');
    const code = text(ctx.body, 'code', true);
    const state = await file.read();
    const tries = attemptLogin(state, req, password);
    const from = addressOf(req, trustProxy);
    const fail = (reason, message) => {
      log(`Login failed from ${from}: ${message.toLowerCase()}`);
      return new ApiError(401, reason, message);
    };
    if (!await verifyPassword(state.password, password)) throw fail('wrong_password', 'Wrong password');
    const { token, key, fresh } = await file.change((s) => {
      // The password can have changed while the old one was checked.
      if (!samePassword(state, s)) throw fail('wrong_password', 'Wrong password');
      if (s.totp && !code) {
        tries.refund();
        throw new ApiError(401, 'code_required', 'A code is required');
      }
      if (s.totp && !useCode(s, code, now())) throw fail('wrong_code', 'Wrong code');
      const old = find(s, req, { cookieOnly: true });
      if (old) s.sessions = s.sessions.filter((x) => x !== old);
      return { ...issue(s, randomBytes(16).toString('hex')), fresh: s };
    });
    tries.clear();
    log(`Login from ${from}`);
    sendCookies(ctx, token, fresh.deviceKey);
    return answer(ctx, fresh, key);
  }

  async function changePassword(ctx) {
    const current = text(ctx.body, 'current');
    const next = text(ctx.body, 'next');
    if ([...normalize(next)].length < MIN_LENGTH || normalize(next) === normalize(current)) {
      throw new ApiError(400, 'weak_password', `The new password needs at least ${MIN_LENGTH} characters and must not be the old one`);
    }
    const state = await file.read();
    const tries = attemptInside(ctx);
    if (!await verifyPassword(state.password, current)) throw new ApiError(403, 'wrong_password', 'Wrong password');
    const password = await hashPassword(next, params);
    const { token, key, fresh } = await file.change((s) => {
      const { id } = own(s, ctx);
      if (!samePassword(state, s)) throw new ApiError(403, 'wrong_password', 'Wrong password');
      s.password = password;
      s.mustChange = false;
      s.printed = null;
      s.deviceKey = randomBytes(32).toString('hex');
      s.sessions = [];
      return { ...issue(s, id), fresh: s };
    });
    // Not clear(): with 2FA, this would allow new guesses for the code.
    tries.refund();
    setups.delete(ctx.session.id);
    log('The password was changed, other sessions have ended');
    sendCookies(ctx, token, fresh.deviceKey);
    return answer(ctx, fresh, key);
  }

  async function setup(ctx) {
    const password = text(ctx.body, 'password');
    const state = await file.read();
    if (state.totp) throw new ApiError(409, 'already_enabled', '2FA is already active');
    const tries = attemptInside(ctx);
    if (!await verifyPassword(state.password, password)) throw new ApiError(403, 'wrong_password', 'Wrong password');
    tries.refund();
    for (const [id, s] of setups) if (now() > s.until) setups.delete(id);
    const secret = newSecret();
    setups.set(ctx.session.id, { secret, until: now() + SETUP });
    return { secret, uri: otpauth(secret) };
  }

  async function enable(ctx) {
    const code = text(ctx.body, 'code').replace(/\s/g, '');
    const pending = setups.get(ctx.session.id);
    if (!pending || now() > pending.until) throw new ApiError(409, 'setup_expired', 'Start the setup of 2FA again');
    const tries = attemptInside(ctx);
    const recoveryCodes = newCodes();
    await file.change((s) => {
      if (s.totp) throw new ApiError(409, 'already_enabled', '2FA is already active');
      const step = findStep(pending.secret, code, now());
      if (step === null) throw new ApiError(403, 'wrong_code', 'Wrong code');
      endOthers(s, ctx);
      s.totp = { secret: pending.secret, step };
      s.recovery = recoveryCodes.map(hashCode);
    });
    tries.refund();
    setups.clear();
    log('2FA was switched on, other sessions have ended');
    return { recoveryCodes };
  }

  async function disable(ctx) {
    await confirmed(ctx, (s) => {
      endOthers(s, ctx);
      s.totp = null;
      s.recovery = [];
    });
    log('2FA was switched off, other sessions have ended');
  }

  async function recovery(ctx) {
    const recoveryCodes = newCodes();
    await confirmed(ctx, (s) => { s.recovery = recoveryCodes.map(hashCode); });
    log('New recovery codes were created');
    return { recoveryCodes };
  }

  async function logout(ctx) {
    await file.change((s) => { s.sessions = s.sessions.filter((x) => x.id !== ctx.session.id); });
    setups.delete(ctx.session.id);
    ctx.res.setHeader('Set-Cookie', cookie(ctx.req, COOKIE, '', 0));
  }

  const routes = [
    {
      method: 'GET', path: '/api/session', public: true,
      async handler({ req }) {
        const s = await session(req);
        return { state: s?.state ?? 'login', secure: isSecure(req), ...(s && { twoFactor: s.twoFactor }) };
      },
    },
    { method: 'POST', path: '/api/login', public: true, handler: login },
    { method: 'POST', path: '/api/logout', handler: logout },
    { method: 'POST', path: '/api/password', handler: changePassword },
    {
      method: 'GET', path: '/api/security',
      async handler() {
        const s = await file.read();
        return { twoFactor: s.totp !== null, recoveryCodesLeft: s.recovery.length, sessions: s.sessions.filter(alive).length };
      },
    },
    { method: 'POST', path: '/api/2fa/setup', handler: setup },
    { method: 'POST', path: '/api/2fa/enable', handler: enable },
    { method: 'POST', path: '/api/2fa/disable', handler: disable },
    { method: 'POST', path: '/api/2fa/recovery', handler: recovery },
    { method: 'POST', path: '/api/sessions/end', handler: (ctx) => file.change((s) => endOthers(s, ctx)) },
  ];

  return { init, resetPassword, session, routes };
}
