// The only code that touches configs/. Everything it does is in admin/CONTRACT.md.
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs/promises';
import { constants, createReadStream } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { hidden } from '../../generator/modules.mjs';
import { ApiError } from './errors.mjs';
import { discard, moveAny, random, removeTemporary, writeAtomic, writeTemporary } from './files.mjs';
import { createHistory, hash } from './history.mjs';
import { checkPath, contains, fold, locate } from './paths.mjs';
import { editMarkdown, editYamlText, readYamlText, toCrlf, usesCrlf } from './yaml-edit.mjs';

const MAX_TEXT = 5 * 1024 * 1024;
const TEXT = /\.(md|ya?ml|txt)$/i;
const MARKER = '.changed';
const READ = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

const notFound = () => new ApiError(404, 'not_found', 'This file does not exist');
const exists = (rel) => new ApiError(409, 'exists', 'This name is already used', { path: rel });
const tooLarge = (limit) => new ApiError(413, 'too_large', 'The file is too large', { limit });

// Problems of the disk that a person can solve. Never contains the absolute path.
function explain(e) {
  if (['EACCES', 'EPERM', 'EROFS', 'EBUSY'].includes(e.code)) return new ApiError(500, 'not_writable', `The folder cannot be read or changed (${e.code})`);
  if (['ENOSPC', 'EDQUOT'].includes(e.code)) return new ApiError(507, 'no_space', 'The disk is full');
  if (['ENAMETOOLONG', 'EINVAL', 'EILSEQ'].includes(e.code) && e.syscall) return new ApiError(400, 'bad_path', 'This name is not possible here');
  return e;
}

// "rename" and "now" are for tests.
export function createStore({ contentDir, dataDir, maxUpload = Infinity, log = () => {}, rename = fs.rename, now = Date.now }) {
  const history = createHistory({ dataDir, log, rename, now });
  const find = (rel, options) => locate(contentDir, rel, options);

  /* ---------- One change after the other ---------- */

  const scope = new AsyncLocalStorage();
  const all = { queue: Promise.resolve() };
  const enqueue = (holder, fn) => {
    const result = holder.queue.then(fn);
    holder.queue = result.catch(() => {});
    return result;
  };

  const lastChange = () => fs.readFile(path.join(contentDir, MARKER), 'utf8').then((t) => t.trim() || null, () => null);

  // tx.dirty is set right before the first file changes, so the marker is also written if something fails later.
  async function run(fn) {
    const tx = { id: random(), dirty: false, done: false, queue: Promise.resolve() };
    try {
      return await fn(tx);
    } finally {
      await tx.queue;
      tx.done = true;
      if (tx.dirty) {
        await writeAtomic(path.join(contentDir, MARKER), tx.id).catch((e) => log(`${MARKER} cannot be written, the website may not notice a change:`, e.message));
      }
    }
  }

  // Every change goes through here. Without a real change, "change" is the id of the last one.
  async function change(fn) {
    const work = async (tx) => ({ ...await fn(tx), change: tx.dirty ? tx.id : await lastChange() });
    const outer = scope.getStore();
    try {
      return await (outer && !outer.done ? enqueue(outer, () => work(outer)) : enqueue(all, () => run(work)));
    } catch (e) {
      throw explain(e);
    }
  }

  async function transaction(fn) {
    const outer = scope.getStore();
    if (outer && !outer.done) return fn();
    return enqueue(all, () => run((tx) => scope.run(tx, fn)));
  }

  const reading = (fn) => async (...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e.code === 'ENOENT') throw notFound(); // disappeared in this moment
      throw explain(e);
    }
  };

  /* ---------- Texts ---------- */

  async function readBytes(spot) {
    if (!spot.stat?.isFile()) return null;
    if (spot.stat.size > MAX_TEXT) throw tooLarge(MAX_TEXT);
    const handle = await fs.open(spot.file, READ);
    try {
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  }

  function decode(bytes) {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new ApiError(422, 'encoding', 'This file is not UTF-8 text');
    }
  }

  // Text and version for a change. "version" must always be given, so that nobody overwrites something by mistake.
  async function current(rel, { version, internal }) {
    if (version === undefined) throw new ApiError(400, 'bad_request', '"version" is missing');
    const spot = await find(rel, { internal });
    if (!spot.stat) free(spot);
    else if (!spot.stat.isFile()) throw exists(rel);
    const bytes = await readBytes(spot);
    const actual = bytes && hash(bytes);
    if (version !== actual) throw new ApiError(409, 'conflict', 'The file has been changed in the meantime', { version: actual });
    return { spot, bytes, text: bytes && decode(bytes) };
  }

  // Can something new be created here?
  function free(spot) {
    if (spot.stat) throw exists(spot.rel);
    if (spot.twin) throw exists(spot.twin);
    if (spot.blocked) throw exists(spot.rel);
  }

  async function createFolders(tx, { base, missing }) {
    for (const name of missing) {
      base = path.join(base, name);
      tx.dirty = true;
      await fs.mkdir(base);
      await fs.chmod(base, 0o755); // the umask may be stricter
    }
  }

  async function put(tx, spot, before, bytes) {
    if (bytes.length > MAX_TEXT) throw tooLarge(MAX_TEXT);
    if (before?.equals(bytes)) return hash(bytes);
    if (before) await history.addText(spot.rel, before);
    await createFolders(tx, spot);
    tx.dirty = true;
    await writeAtomic(spot.file, bytes);
    return hash(bytes);
  }

  /* ---------- Files and folders ---------- */

  // Whole icons and site.yaml only disappear on purpose.
  function protect(spot, top) {
    if (spot.rel.includes('/')) return;
    if (fold(spot.rel) === 'site.yaml' || (spot.stat.isDirectory() && !top)) throw new ApiError(403, 'protected', 'This cannot be moved or deleted here');
  }

  // Versions stay longer than the trash.
  async function keepTexts(rel, file, budget = { left: 500 }) {
    const stat = await fs.lstat(file);
    if (stat.isDirectory()) {
      for (const name of await fs.readdir(file)) if (!hidden(name)) await keepTexts(`${rel}/${name}`, path.join(file, name), budget);
    } else if (stat.isFile() && TEXT.test(rel) && stat.size <= MAX_TEXT && budget.left-- > 0) await history.addText(rel, await fs.readFile(file));
  }

  async function receive(stream, dir, limit) {
    let size = 0;
    // Without destroyOnReturn an answer could not be sent any more.
    const chunks = stream.iterator ? stream.iterator({ destroyOnReturn: false }) : stream;
    const tmp = await writeTemporary(dir, async (handle) => {
      for await (const chunk of chunks) {
        size += chunk.length;
        if (size > limit) throw tooLarge(limit);
        await handle.writeFile(chunk);
      }
      if (stream.readableAborted || stream.errored) throw new Error('aborted');
    }).catch((e) => {
      if (stream.readableAborted || stream.errored) throw new ApiError(400, 'aborted', 'The upload was interrupted');
      throw e;
    });
    return { tmp, size };
  }

  // Where an upload goes. An existing file with another spelling is replaced under its own name.
  async function uploadSpot(rel, overwrite) {
    let spot = await find(rel);
    if (spot.twin && overwrite && fold(spot.twin) === fold(rel) && !spot.missing.length) spot = await find(spot.twin);
    if (spot.stat && !(overwrite && spot.stat.isFile())) throw exists(spot.rel);
    if (!spot.stat) free(spot);
    return spot;
  }

  const store = {
    async init() {
      for (const [dir, name] of [[contentDir, 'CONTENT_DIR'], [dataDir, 'DATA_DIR']]) {
        try {
          if (dir === dataDir) await fs.mkdir(dir, { recursive: true, mode: 0o700 });
          const test = await writeTemporary(dir, () => {});
          await discard(test);
        } catch (e) {
          throw new Error(`The folder ${dir} (${name}) is missing or cannot be written by user ${process.getuid?.() ?? '?'} (${e.code ?? e.message})`);
        }
      }
      const [content, data] = await Promise.all([contentDir, dataDir].map((d) => fs.realpath(d)));
      if (contains(content, data) || contains(data, content)) throw new Error('DATA_DIR and CONTENT_DIR must be separate folders, otherwise private data could be published');
      await removeTemporary(contentDir);
      await removeTemporary(dataDir);
      await history.init();
    },

    readText: reading(async (rel, { internal } = {}) => {
      const bytes = await readBytes(await find(rel, { internal }));
      return bytes && { text: decode(bytes).replace(/^\uFEFF/, ''), version: hash(bytes) };
    }),

    async writeText(rel, text, { version, internal } = {}) {
      if (typeof text !== 'string') throw new ApiError(400, 'bad_request', 'The text is missing');
      return change(async (tx) => {
        const now = await current(rel, { version, internal });
        let next = text.toWellFormed().replace(/^\uFEFF/, '');
        // A browser knows neither of them, and every line would be different.
        if (now.text && usesCrlf(now.text)) next = toCrlf(next);
        if (now.text?.startsWith('\uFEFF')) next = `\uFEFF${next}`;
        return { version: await put(tx, now.spot, now.bytes, Buffer.from(next)) };
      });
    },

    readYaml: reading(async (rel, { internal } = {}) => {
      const bytes = await readBytes(await find(rel, { internal }));
      return bytes && { values: readYamlText(decode(bytes)), version: hash(bytes) };
    }),

    async editYaml(rel, changes, { version, internal } = {}) {
      return change(async (tx) => {
        const now = await current(rel, { version, internal });
        const { text, values } = editYamlText(now.text ?? '', changes);
        if (!now.bytes && !text) return { version: null, values };
        return { version: await put(tx, now.spot, now.bytes, Buffer.from(text)), values };
      });
    },

    async editHeader(rel, changes, body, { version, internal } = {}) {
      return change(async (tx) => {
        const now = await current(rel, { version, internal });
        const { text, values } = editMarkdown(now.text ?? '', changes ?? [], body);
        if (!now.bytes && !text && body === undefined) return { version: null, values };
        return { version: await put(tx, now.spot, now.bytes, Buffer.from(text)), values };
      });
    },

    list: reading(async (rel = '') => {
      let dir = contentDir;
      if (rel !== '') {
        const spot = await find(rel);
        if (!spot.stat?.isDirectory()) return [];
        dir = spot.file;
      }
      const entries = await Promise.all((await fs.readdir(dir)).filter((n) => !hidden(n)).map(async (name) => {
        const stat = await fs.lstat(path.join(dir, name)).catch(() => null);
        if (!stat?.isFile() && !stat?.isDirectory()) return null;
        const isDir = stat.isDirectory();
        return { name, path: rel ? `${rel}/${name}` : name, dir: isDir, size: isDir ? 0 : stat.size, mtime: Math.round(stat.mtimeMs) };
      }));
      return entries.filter(Boolean).sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true }));
    }),

    openRead: reading(async (rel) => {
      const { stat, file } = await find(rel);
      if (!stat?.isFile()) throw notFound();
      return {
        size: stat.size,
        mtime: Math.round(stat.mtimeMs),
        // Both ends are included, like in a Range header.
        stream: (start = 0, end = stat.size - 1) => (end < start ? Readable.from([]) : createReadStream(file, { flags: READ, start, end })),
      };
    }),

    // Other changes do not have to wait for a slow upload, only for the moment when it becomes visible.
    async upload(rel, stream, { overwrite = false, limit = maxUpload } = {}) {
      let tmp;
      try {
        const { base } = await uploadSpot(rel, overwrite);
        const file = await receive(stream, base, Math.min(limit, maxUpload));
        tmp = file.tmp;
        return await change(async (tx) => {
          const spot = await uploadSpot(rel, overwrite);
          if (!await fs.lstat(tmp).catch(() => null)) throw new ApiError(409, 'conflict', 'The folder was moved or deleted during the upload');
          if (spot.stat) await history.addCopy(spot.rel, spot.file);
          await createFolders(tx, spot);
          tx.dirty = true;
          await moveAny(tmp, spot.file, rename);
          return { path: spot.rel, size: file.size };
        });
      } catch (e) {
        if (tmp) await discard(tmp).catch(() => {});
        throw explain(e);
      }
    },

    async mkdir(rel) {
      return change(async (tx) => {
        const spot = await find(rel);
        free(spot);
        await createFolders(tx, { base: spot.base, missing: [...spot.missing, path.basename(spot.file)] });
      });
    },

    // top: true is needed for the folder of an icon.
    async move(from, to, { top = false } = {}) {
      return change(async (tx) => {
        const source = await find(from);
        checkPath(to);
        if (!source.stat) throw notFound();
        protect(source, top);
        if (from === to) return;
        if (contains(from, to) && fold(from) !== fold(to)) throw new ApiError(400, 'bad_path', 'A folder cannot be moved into itself');
        const target = await find(to);
        // Changing only upper and lower case finds the same file on macOS and Windows.
        if (target.twin !== from) free(target);
        await createFolders(tx, target);
        tx.dirty = true;
        await moveAny(source.file, target.file, rename);
      });
    },

    async remove(rel, { top = false, internal } = {}) {
      return change(async (tx) => {
        const spot = await find(rel, { internal });
        if (!spot.stat) throw notFound();
        protect(spot, top);
        await keepTexts(rel, spot.file);
        tx.dirty = true;
        await history.addDeleted(rel, spot.file);
      });
    },

    history: ({ path: rel } = {}) => history.list(rel),

    async readVersion(id) {
      return (await history.text(id))?.replace(/^\uFEFF/, '') ?? null;
    },

    async restore(id) {
      return change(async (tx) => {
        const entry = await history.get(id);
        if (!entry) throw new ApiError(404, 'not_found', 'This version does not exist any more');
        const spot = await find(entry.path, { internal: true });
        if (!spot.stat) free(spot);
        if (entry.kind === 'text') {
          if (spot.stat && !spot.stat.isFile()) throw exists(entry.path);
          await put(tx, spot, await readBytes(spot), await history.bytes(entry));
          return { path: entry.path };
        }
        history.hold(id);
        await createFolders(tx, spot);
        tx.dirty = true;
        let replaced;
        if (spot.stat) {
          await keepTexts(entry.path, spot.file);
          // A file can be replaced in one step, a folder has to go first.
          if (spot.stat.isFile() && !entry.dir) await history.addCopy(entry.path, spot.file);
          else replaced = await history.addDeleted(entry.path, spot.file);
        }
        try {
          await moveAny(history.data(entry), spot.file, rename);
        } catch (e) {
          if (replaced) {
            await moveAny(history.data(replaced), spot.file, rename);
            await history.drop(replaced);
          }
          throw e;
        }
        await history.drop(entry);
        return { path: entry.path };
      });
    },

    transaction,
  };
  return store;
}
