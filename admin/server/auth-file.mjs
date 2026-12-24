// auth.json: password hash, 2FA and sessions. "reset-password" changes it from another process while the server
// is running, so nothing is kept in memory and a lock file makes sure that changes happen one after the other.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { ApiError } from './errors.mjs';

// Space that is given back when the disk is full, so that the owner can still log in.
const RESERVE = 1024 * 1024;
const RETAKE = 10 * 60_000;
const isFull = (e) => e.code === 'ENOSPC' || e.code === 'EDQUOT';

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isHex = (v, bytes) => typeof v === 'string' && v.length === bytes * 2 && /^[0-9a-f]+$/.test(v);
const isCount = (v, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

function valid(s) {
  if (!isMap(s) || s.version !== 1 || !isMap(s.password) || typeof s.mustChange !== 'boolean') return false;
  const { salt, hash, N, r, p } = s.password;
  return isHex(salt, 16) && isHex(hash, 32) && isHex(s.deviceKey, 32)
    && (s.printed === null || isHex(s.printed, 32))
    && isCount(N, 2 ** 20) && N > 1 && Number.isInteger(Math.log2(N)) && isCount(r, 32) && r > 0 && isCount(p, 16) && p > 0
    && (s.totp === null || (isMap(s.totp) && /^[A-Z2-7]{32}$/.test(s.totp.secret) && isCount(s.totp.step)))
    && Array.isArray(s.recovery) && s.recovery.every((h) => isHex(h, 32))
    && Array.isArray(s.sessions)
    && s.sessions.every((x) => isMap(x) && isHex(x.id, 16) && isHex(x.hash, 32) && isHex(x.key, 32) && isCount(x.created) && isCount(x.used));
}

export function createAuthFile({ dataDir, lockStale = 10_000, open = fs.open }) {
  const file = path.join(dataDir, 'auth.json');
  const lock = path.join(dataDir, 'auth.lock');
  const reserve = path.join(dataDir, 'auth.reserve');
  let released = null; // when the reserve was given back
  let queue = Promise.resolve();

  // null: there is no file. Everything that is not completely right is an error, never a new start.
  async function read() {
    let text;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw new Error(`Cannot read ${file}: ${e.code}`);
    }
    let state;
    try {
      state = JSON.parse(text);
    } catch { /* the message of JSON.parse would quote the content */ }
    if (!valid(state)) {
      throw new Error(`${file} is damaged, so nobody can log in. "reset-password" creates a new password and switches 2FA off.`);
    }
    return state;
  }

  async function write(state, stillLocked) {
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      const handle = await open(tmp, 'wx', 0o600);
      try {
        await handle.writeFile(JSON.stringify(state, null, 2));
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (!await stillLocked()) throw new Error(`Lost the lock of ${file}, nothing was saved`);
      await fs.rename(tmp, file);
    } catch (e) {
      await fs.rm(tmp, { force: true });
      throw e;
    }
    // Not every file system can do this for a folder.
    const dir = await fs.open(dataDir, 'r').catch(() => null);
    await dir?.sync().catch(() => {});
    await dir?.close();
  }

  const holder = () => fs.readFile(lock, 'utf8').catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });

  // A lock is old if it did not change while we watched, so the clocks of two containers do not matter.
  async function acquire() {
    const token = randomBytes(16).toString('hex');
    let seen = null;
    let since = 0;
    let blocked = false;
    for (;;) {
      try {
        const handle = await open(lock, 'wx', 0o600);
        try {
          await handle.writeFile(token);
          return token;
        } catch (e) {
          await fs.rm(lock, { force: true }); // the disk is full
          throw e;
        } finally {
          await handle.close();
        }
      } catch (e) {
        if (e.code !== 'EEXIST') throw Object.assign(new Error(`Cannot write to ${dataDir}: ${e.code}`), { code: e.code });
      }
      const other = await holder();
      if (other === null) continue;
      if (other !== seen) {
        seen = other;
        since = performance.now();
        blocked = false;
      } else if (performance.now() - since > lockStale) {
        blocked = !await breakLock(seen, blocked);
        since = performance.now();
      }
      await sleep(20);
    }
  }

  // Only one process may remove a certain old lock. Otherwise a slow one could move the new lock of a faster one.
  // Returns false if somebody else is doing it. "force": they had enough time, so they crashed.
  async function breakLock(seen, force) {
    const claim = `${lock}.${createHash('sha256').update(seen).digest('hex').slice(0, 12)}.tmp`;
    if (force) await fs.rm(claim, { force: true });
    try {
      await (await open(claim, 'wx', 0o600)).close();
    } catch (e) {
      if (e.code === 'EEXIST') return false;
      throw Object.assign(new Error(`Cannot write to ${dataDir}: ${e.code}`), { code: e.code });
    }
    try {
      // It may be a new lock by now.
      if (await holder() === seen) await removeLock(seen);
    } finally {
      await fs.rm(claim, { force: true });
    }
    return true;
  }

  async function removeLock(seen) {
    const aside = `${lock}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await fs.rename(lock, aside);
    } catch (e) {
      if (e.code === 'ENOENT') return; // its owner was only slow
      throw new Error(`Cannot remove ${lock}: ${e.code}`);
    }
    // The owner was only slow, and somebody else has a new lock: give it back.
    if (await fs.readFile(aside, 'utf8') !== seen) await fs.link(aside, lock).catch(() => {});
    await fs.rm(aside, { force: true });
  }

  async function locked(work) {
    await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
    const token = await acquire();
    const mine = async () => await holder() === token;
    try {
      return await work(mine);
    } finally {
      if (await mine()) await fs.rm(lock, { force: true });
    }
  }

  async function takeReserve() {
    if ((await fs.stat(reserve).catch(() => null))?.size === RESERVE) return;
    try {
      // Random, because some file systems do not store zeros.
      await fs.writeFile(reserve, randomBytes(RESERVE), { mode: 0o600 });
      released = null;
    } catch {
      await fs.rm(reserve, { force: true }).catch(() => {});
      released = performance.now();
    }
  }

  async function withSpace(work) {
    try {
      const result = await locked(work);
      if (released !== null && performance.now() - released > RETAKE) await takeReserve();
      return result;
    } catch (e) {
      if (!isFull(e)) throw e;
    }
    await fs.rm(reserve, { force: true });
    released = performance.now();
    try {
      return await locked(work);
    } catch (e) {
      throw isFull(e) ? new ApiError(507, 'no_space', 'The disk is full') : e;
    }
  }

  function inOrder(work) {
    const run = queue.then(() => withSpace(work));
    queue = run.catch(() => {});
    return run;
  }

  async function existing() {
    const state = await read();
    if (!state) throw new Error(`${file} is missing, so nobody can log in. Restart the panel or run "reset-password".`);
    return state;
  }

  return {
    read: existing,
    // change(state) works on what is in the file now. If it throws, nothing is saved.
    change: (change) => inOrder(async (mine) => {
      const state = await existing();
      const result = await change(state);
      await write(state, mine);
      return result;
    }),
    // Returns false if there is a password already.
    create: (make) => inOrder(async (mine) => {
      for (const f of await fs.readdir(dataDir)) {
        if (/^auth\.(json|lock)\.[0-9a-f]{12}\.tmp$/.test(f)) await fs.rm(path.join(dataDir, f), { force: true });
      }
      const fresh = !await read();
      if (fresh) await write(await make(), mine);
      await takeReserve();
      return fresh;
    }),
    replace: (state) => inOrder((mine) => write(state, mine)),
  };
}
