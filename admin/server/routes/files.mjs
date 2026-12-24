// Files in configs/: list, download, upload, move, delete, and their history.
import { pipeline } from 'node:stream/promises';
import { ApiError } from '../errors.mjs';
import { checkPath } from '../paths.mjs';
import { accepts, extension, historyPolicy, policy } from '../policy.mjs';

// Only these are shown by the browser, everything else is a download. HTML must never be in this list.
const TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.avif': 'image/avif', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.flac': 'audio/flac', '.wav': 'audio/wav', '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8',
};

const PROTECTED = { 'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
const RASTER = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'];
const MAX_RASTER = 60 * 1024 * 1024;
const MAX_THUMBS = 500;
// A photo of a phone can have 108 million. A small file can have far more, and each of them needs 3 to 4 bytes of memory.
const MAX_PIXELS = 110e6;

export function disposition(kind, name) {
  const ascii = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .()-]/g, '_');
  const encoded = encodeURIComponent(name.toWellFormed()).replace(/['()*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

// { start, end }, null for the whole file, or false if there is nothing in this range.
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null; // several ranges at once are not needed
  if (!m[1]) return Number(m[2]) && size ? { start: Math.max(0, size - Number(m[2])), end: size - 1 } : false;
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[2] && Number(m[2]) < start) return null;
  return start < size ? { start, end } : false;
}

export default (deps) => {
  const { store, config } = deps;
  const thumbs = new Map(); // the newest ones, by path and version of the file
  let making = Promise.resolve();
  const notAllowed = () => new ApiError(403, 'not_allowed', 'This path cannot be used here');

  async function allowed(rel, { write = false } = {}) {
    if (rel !== '') checkPath(rel);
    const rule = await policy(deps, rel);
    if (!rule || (write && !rule.write)) throw notAllowed();
    return rule;
  }
  const accepted = (rule, name) => {
    if (!accepts(rule, name)) throw new ApiError(415, 'file_type', 'This type of file is not possible here', { accept: rule.accept });
  };

  // [{ path, dir }] of a file or folder with everything in it.
  async function tree(rel) {
    const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const top = (await store.list(parent)).find((e) => e.path === rel);
    if (!top) throw new ApiError(404, 'not_found', 'This file does not exist');
    const found = [];
    const walk = async (entry) => {
      found.push(entry);
      if (entry.dir) for (const e of await store.list(entry.path)) await walk(e);
    };
    await walk(top);
    return found;
  }

  async function download({ req, res, query }) {
    const rel = query.get('path') ?? '';
    checkPath(rel);
    await allowed(rel);
    const file = await store.openRead(rel);
    const type = TYPES[extension(rel)];
    const tag = `"${file.size.toString(36)}-${file.mtime.toString(36)}"`;
    const wanted = !req.headers['if-range'] || req.headers['if-range'] === tag ? parseRange(req.headers.range, file.size) : null;
    const headers = {
      'Content-Type': type ?? 'application/octet-stream',
      'Content-Disposition': disposition(type ? 'inline' : 'attachment', rel.split('/').at(-1)),
      ...PROTECTED,
      'Accept-Ranges': 'bytes',
      ETag: tag,
    };
    if (wanted === false) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${file.size}`, 'Content-Length': 0 }).end();
      return res;
    }
    const { start, end } = wanted ?? { start: 0, end: file.size - 1 };
    res.writeHead(wanted ? 206 : 200, {
      ...headers, 'Content-Length': end - start + 1, ...(wanted ? { 'Content-Range': `bytes ${start}-${end}/${file.size}` } : {}),
    });
    if (req.method === 'HEAD') res.end();
    // Players close the connection all the time, that is no error.
    else await pipeline(file.stream(start, end), res).catch(() => res.destroy());
    return res;
  }

  // Small versions of photos, so that a folder of them does not have to be loaded completely.
  // Everything that cannot be made smaller comes as it is, SVG too: it must never be drawn on the server.
  async function thumb(ctx) {
    const rel = ctx.query.get('path') ?? '';
    checkPath(rel);
    await allowed(rel);
    const file = await store.openRead(rel);
    if (!RASTER.includes(extension(rel)) || file.size < 50_000 || file.size > MAX_RASTER) return download(ctx);
    const key = `${file.size} ${file.mtime} ${rel}`;
    if (!thumbs.has(key)) {
      // One after the other, large photos need a lot of memory.
      const made = making.then(async () => {
        const { default: sharp } = await import('sharp');
        const bytes = Buffer.concat(await file.stream().toArray());
        // Reads only the start of the file, so this needs no limit.
        const { width, height } = await sharp(bytes, { limitInputPixels: false }).metadata();
        if (width * height > MAX_PIXELS) return 'too large';
        return sharp(bytes, { limitInputPixels: MAX_PIXELS }).rotate().resize(320, 320, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer();
      }).catch(() => null);
      making = made;
      thumbs.set(key, made);
      if (thumbs.size > MAX_THUMBS) thumbs.delete(thumbs.keys().next().value);
    }
    const image = await thumbs.get(key);
    if (!image) return download(ctx);
    // The browser would have the same problem with the original.
    if (image === 'too large') throw new ApiError(413, 'too_large', 'This image has too many pixels');
    ctx.res.writeHead(200, { ...PROTECTED, 'Content-Type': 'image/webp', 'Content-Length': image.length }).end(ctx.req.method === 'HEAD' ? undefined : image);
    return ctx.res;
  }

  async function upload({ req, query }) {
    try {
      const rel = query.get('path') ?? '';
      checkPath(rel);
      const rule = await allowed(rel, { write: true });
      accepted(rule, rel);
      const limit = Math.min(rule.limit ?? Infinity, config.maxUpload ?? Infinity);
      if (Number(req.headers['content-length']) > limit) throw new ApiError(413, 'too_large', 'The file is too large', { limit });
      return await store.upload(rel, req, { overwrite: query.get('overwrite') === '1', limit });
    } catch (e) {
      req.resume(); // otherwise the browser reports a broken connection instead of the reason
      throw e;
    }
  }

  async function version(id) {
    const entry = (await store.history()).find((e) => e.id === id);
    if (!entry || !historyPolicy(entry.path)) throw new ApiError(404, 'not_found', 'This version does not exist any more');
    return entry;
  }

  return [
    {
      method: 'GET',
      path: '/api/files',
      async handler({ query }) {
        const rel = query.get('path') ?? '';
        await allowed(rel);
        const entries = await store.list(rel);
        const rules = await Promise.all(entries.map((e) => policy(deps, e.path)));
        // What may be added to this folder, so that nobody uploads something large in vain.
        const rule = await policy(deps, rel ? `${rel}/x.png` : 'x.png');
        const limit = Math.min(rule?.limit ?? Infinity, config.maxUpload ?? Infinity);
        return {
          entries: entries.filter((_, i) => rules[i]),
          upload: rule?.write ? { accept: rule.accept, limit: Number.isFinite(limit) ? limit : null } : null,
        };
      },
    },
    { method: 'GET', path: '/api/file', cookieOnly: true, handler: download },
    { method: 'GET', path: '/api/thumb', cookieOnly: true, handler: thumb },
    { method: 'PUT', path: '/api/file', raw: true, handler: upload },
    {
      method: 'POST',
      path: '/api/files/mkdir',
      async handler({ body }) {
        const rel = body?.path;
        checkPath(rel);
        await allowed(`${rel}/x`, { write: true }); // a folder is only useful if something may be in it
        return store.mkdir(rel);
      },
    },
    {
      method: 'POST',
      path: '/api/files/move',
      async handler({ body }) {
        const { from, to } = body ?? {};
        checkPath(from);
        checkPath(to);
        return store.transaction(async () => {
          await allowed(from, { write: true });
          await allowed(to, { write: true });
          for (const { path, dir } of await tree(from)) {
            await allowed(path, { write: true });
            const target = to + path.slice(from.length);
            const rule = await allowed(dir ? `${target}/x` : target, { write: true });
            if (!dir) accepted(rule, target);
          }
          return store.move(from, to);
        });
      },
    },
    {
      method: 'POST',
      path: '/api/files/delete',
      async handler({ body }) {
        const rel = body?.path;
        checkPath(rel);
        return store.transaction(async () => {
          await allowed(rel, { write: true });
          for (const { path } of await tree(rel)) await allowed(path, { write: true });
          return store.remove(rel);
        });
      },
    },
    {
      method: 'GET',
      path: '/api/history',
      async handler({ query }) {
        const rel = query.get('path') || null;
        if (rel) {
          checkPath(rel);
          if (!historyPolicy(rel)) throw notAllowed();
        }
        return { entries: (await store.history(rel ? { path: rel } : {})).filter((e) => historyPolicy(e.path)) };
      },
    },
    {
      method: 'GET',
      path: '/api/history/:id',
      async handler({ params }) {
        const entry = await version(params.id);
        const text = await store.readVersion(entry.id);
        // To compare. null if there is no text at this place any more.
        const now = text === null ? null : await store.readText(entry.path).catch((e) => {
          if (e instanceof ApiError) return null;
          throw e;
        });
        return { text, current: now?.text ?? null };
      },
    },
    { method: 'POST', path: '/api/history/:id/restore', handler: async ({ params }) => store.restore((await version(params.id)).id) },
  ];
};
