// Old versions of texts and the trash, both in dataDir:
//   history/<id>/ and trash/<id>/, each with meta.json and data (a file or a folder)
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { discard, moveAny, random, writeAtomic } from './files.mjs';
import { contains } from './paths.mjs';

const VERSIONS = 30; // of each text
const DAYS = 30; // in the trash
const MAX_TEXT = 5 * 1024 * 1024;

export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 32);

async function sizeOf(file) {
  const stat = await fs.lstat(file);
  if (!stat.isDirectory()) return stat.size;
  let size = 0;
  for (const name of await fs.readdir(file)) size += await sizeOf(path.join(file, name));
  return size;
}

export function createHistory({ dataDir, log, rename, now }) {
  const folders = { text: path.join(dataDir, 'history'), deleted: path.join(dataDir, 'trash') };
  let loading;
  let last = 0;
  let held = null; // is being restored and must not be cleaned up
  const folder = (entry) => path.join(folders[entry.kind], entry.id);
  const data = (entry) => path.join(folder(entry), 'data');

  // Only this process writes here, so the list is read once.
  const load = () => (loading ??= (async () => {
    const entries = new Map();
    for (const [kind, dir] of Object.entries(folders)) {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      for (const id of await fs.readdir(dir)) {
        if (!/^[a-z0-9-]+$/.test(id)) continue;
        try {
          const meta = JSON.parse(await fs.readFile(path.join(dir, id, 'meta.json'), 'utf8'));
          await fs.lstat(path.join(dir, id, 'data'));
          entries.set(id, { ...meta, id, kind });
          last = Math.max(last, Date.parse(meta.time));
        } catch (e) {
          log(`History: ${kind} ${id} is incomplete and is ignored (${e.code ?? e.name})`);
        }
      }
    }
    return entries;
  })().catch((e) => {
    loading = undefined;
    throw e;
  }));

  // The description is written first: data without it could not be restored.
  async function add(kind, rel, { size, dir = false, sum }, fill) {
    const entries = await load();
    last = Math.max(now(), last + 1); // never the same time twice, so the order is clear
    const entry = { id: `${last.toString(36)}-${random()}`, path: rel, time: new Date(last).toISOString(), kind, size, dir, ...(sum ? { sum } : {}) };
    await fs.mkdir(folder(entry), { mode: 0o700 });
    try {
      await writeAtomic(path.join(folder(entry), 'meta.json'), JSON.stringify(entry), 0o600);
      await fill(data(entry));
    } catch (e) {
      await discard(folder(entry));
      throw e;
    }
    entries.set(entry.id, entry);
    await prune().catch((e) => log('History:', e.message));
    return entry;
  }

  async function drop(entry) {
    (await load()).delete(entry.id);
    await discard(folder(entry));
  }

  const sorted = async () => [...(await load()).values()].sort((a, b) => (a.time < b.time ? 1 : -1));

  async function prune() {
    const count = new Map();
    for (const entry of await sorted()) {
      const n = (count.get(entry.path) ?? 0) + (entry.kind === 'text' ? 1 : 0);
      count.set(entry.path, n);
      const old = entry.kind === 'text' ? n > VERSIONS : now() - Date.parse(entry.time) > DAYS * 86_400_000;
      if (old && entry.id !== held) await drop(entry);
    }
  }

  return {
    async init() {
      await load();
      await prune();
    },
    async list(rel) {
      return (await sorted()).filter((e) => rel == null || contains(rel, e.path))
        .map(({ id, path: p, time, kind, size, dir }) => ({ id, path: p, time, kind, size, dir }));
    },
    get: async (id) => (await load()).get(id) ?? null,
    drop,
    data,
    hold: (id) => { held = id; },

    async addText(rel, bytes) {
      const sum = hash(bytes);
      const newest = (await sorted()).find((e) => e.kind === 'text' && e.path === rel);
      if (newest?.sum !== sum) await add('text', rel, { size: bytes.length, sum }, (to) => writeAtomic(to, bytes, 0o600));
    },
    // Moves something into the trash.
    async addDeleted(rel, file) {
      const dir = (await fs.lstat(file)).isDirectory();
      return add('deleted', rel, { size: await sizeOf(file), dir }, (to) => moveAny(file, to, rename));
    },
    // The same for a file that is replaced right after this, and must not be missing for a moment.
    async addCopy(rel, file) {
      return add('deleted', rel, { size: await sizeOf(file) }, (to) => fs.link(file, to).catch(() => fs.copyFile(file, to, fs.constants.COPYFILE_EXCL)));
    },

    bytes: (entry) => fs.readFile(data(entry)),
    // null if it is no text.
    async text(id) {
      const entry = (await load()).get(id);
      if (!entry || entry.dir || entry.size > MAX_TEXT) return null;
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await fs.readFile(data(entry)));
        return text.includes('\0') ? null : text;
      } catch {
        return null;
      }
    },
  };
}
