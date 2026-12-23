// Opens the ZIP archive of an EPUB. Its content is untrusted: nothing is ever written to a path from the archive.
import path from 'node:path';
import { unzipSync } from 'fflate';

export const LIMITS = { file: 300e6, total: 400e6, text: 20e6, entries: 10_000 };
const UNUSED = /\/$|\.(css|js|ttf|otf|woff2?|mp3|m4a|mp4|ogg|wav|webm)$/i;

// code: broken, drm, large or empty. The texts are in module.mjs.
export class BookError extends Error {
  constructor(code, detail) {
    super(detail ?? code);
    this.code = code;
  }
}

// Address of a file inside the archive. ".." can never leave it.
export const inside = (rel, from = '') => path.posix.resolve('/', path.posix.dirname(`/${from}`), rel).slice(1);

const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function openZip(data, limits = LIMITS) {
  let total = 0;
  let count = 0;
  // The sizes come from the headers. fflate never writes more than the header says.
  const filter = ({ name, size, originalSize }) => {
    if (++count > limits.entries) throw new BookError('large');
    if (UNUSED.test(name) || name.includes('\\') || name.split('/').includes('..')) return false;
    total += Math.max(size, originalSize);
    if (total > limits.total) throw new BookError('large');
    return true;
  };
  const files = new Map(Object.entries(unzipSync(data, { filter })).map(([name, bytes]) => [inside(name), bytes]));

  return {
    bytes: (file) => files.get(file),
    // Follows a link in the file "from". Returns { file, id }, or null if it leads nowhere.
    find(href, from) {
      const [target, id = ''] = String(href ?? '').trim().split(/#(.*)/s);
      const hit = target ? [decode(target), target].map((p) => inside(p, from)).find((p) => files.has(p)) : from;
      return hit === undefined ? null : { file: hit, id: decode(id) };
    },
    text(file) {
      const bytes = files.get(file);
      if (!bytes) return null;
      if (bytes.length > limits.text) throw new BookError('large');
      const name = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
        : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be'
          : /^\s*<\?xml[^>]*encoding=["']([\w-]+)/.exec(Buffer.from(bytes.subarray(0, 200)).toString('latin1'))?.[1] ?? 'utf-8';
      try {
        return new TextDecoder(name).decode(bytes);
      } catch {
        return new TextDecoder().decode(bytes);
      }
    },
  };
}
