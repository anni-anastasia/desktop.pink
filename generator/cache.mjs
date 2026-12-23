// Files that are expensive to create (thumbnails, copies of media, answers of APIs) are kept between builds.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const hash = (parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);

export function createCache(dir) {
  const used = new Set();
  const running = new Map();

  // Returns the path of a cached file. "make" gets a temporary path and writes the file if it does not exist yet.
  // Everything that influences the result belongs into "parts".
  async function file(parts, ext, make) {
    const name = hash(parts) + ext;
    const target = path.join(dir, name);
    used.add(name);
    if (running.has(name)) return running.get(name);
    const job = (async () => {
      if (await fs.access(target).then(() => true, () => false)) return target;
      await fs.mkdir(dir, { recursive: true });
      const tmp = path.join(dir, `tmp-${process.pid}-${name}`);
      try {
        await make(tmp);
        await fs.rename(tmp, target);
      } finally {
        await fs.rm(tmp, { force: true });
      }
      return target;
    })();
    running.set(name, job);
    try {
      return await job;
    } finally {
      running.delete(name);
    }
  }

  // Small values that may change, for example the last answer of an API.
  async function get(parts) {
    const name = `${hash(parts)}.value`;
    used.add(name);
    try {
      return JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
    } catch {
      return undefined;
    }
  }
  async function set(parts, value) {
    const name = `${hash(parts)}.value`;
    used.add(name);
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `tmp-${process.pid}-${name}`);
    await fs.writeFile(tmp, JSON.stringify(value));
    await fs.rename(tmp, path.join(dir, name));
  }

  // Removes everything the last build did not need.
  async function prune() {
    for (const name of await fs.readdir(dir).catch(() => [])) {
      if (!used.has(name)) await fs.rm(path.join(dir, name), { force: true });
    }
  }

  return { dir, file, get, set, prune };
}
