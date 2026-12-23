// EPUB files from configs/<name>/files. The browser gets clean chapters and pictures, never the EPUB itself.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fillImages } from './chapter.mjs';
import { readEpub } from './epub.mjs';
import { BookError, LIMITS } from './zip.mjs';

// Change this number if the result for the same EPUB changes.
const VERSION = 1;
const FORMATS = ['jpeg', 'png', 'gif', 'webp', 'svg', 'heif'];

const PROBLEMS = {
  drm: { en: 'the book is copy-protected (DRM) and is skipped', de: 'das Buch ist kopiergeschützt (DRM) und wird übersprungen' },
  large: { en: 'the book is too large when unpacked and is skipped', de: 'das Buch ist entpackt zu groß und wird übersprungen' },
  empty: { en: 'no readable chapters were found, the book is skipped', de: 'keine lesbaren Kapitel gefunden, das Buch wird übersprungen' },
  broken: { en: 'the file is damaged or not an EPUB and is skipped', de: 'die Datei ist beschädigt oder kein EPUB und wird übersprungen' },
};

const hash = (text) => createHash('sha256').update(text).digest('hex');
const number = (n) => String(n + 1).padStart(3, '0');

async function toWebp(bytes, size, tmp) {
  const { default: sharp } = await import('sharp');
  const image = sharp(bytes, { limitInputPixels: 60e6 });
  if (!FORMATS.includes((await image.metadata()).format)) throw new Error('unknown format');
  const { width, height } = await image.rotate().resize({ ...size, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toFile(tmp);
  return { width, height };
}

// Everything about one book comes from the cache, the EPUB is only opened if something is missing.
async function loadBook(ctx, { rel, file, size, mtime }) {
  if (size > LIMITS.file) throw new BookError('large');
  const key = [VERSION, rel, size, mtime];
  let opened;
  const open = () => (opened ??= fs.readFile(file).then((data) => readEpub(new Uint8Array(data))));
  const image = (at) => ctx.cached([...key, 'image', at], '.webp', async (tmp) => toWebp((await open()).zip.bytes(at), { width: 1400, height: 1400 }, tmp));
  const thumb = (at) => ctx.cached([...key, 'cover', at], '.webp', async (tmp) => toWebp((await open()).zip.bytes(at), { width: 320, height: 480 }, tmp));

  const result = await ctx.cached([...key, 'book'], '.json', async (tmp) => {
    const { zip, images, cover, ...book } = await open();
    const { default: sharp } = await import('sharp');
    book.images = [];
    for (const at of images) {
      // A damaged picture is left out, the text is still worth reading.
      const made = await image(at).then((f) => sharp(f).metadata(), () => null);
      book.images.push(made && { at, width: made.width, height: made.height });
    }
    book.cover = cover && await thumb(cover).then(() => cover, () => null);
    await fs.writeFile(tmp, JSON.stringify(book));
  });
  const book = JSON.parse(await fs.readFile(result, 'utf8'));
  return {
    ...book,
    cover: book.cover && await thumb(book.cover),
    images: await Promise.all(book.images.map(async (i) => i && { ...i, file: await image(i.at) })),
  };
}

// Writes the files of one book and returns its entry for the shelf.
function publishBook(ctx, book, rel, folder) {
  const { strings } = ctx;
  const title = book.title || rel.slice(rel.lastIndexOf('/') + 1).replace(/\.epub$/i, '');
  const urls = book.images.map((i, n) => i && ctx.publish(i.file, `${folder}/img-${number(n)}.webp`));
  const version = hash(JSON.stringify(book)).slice(0, 8);
  const name = (n) => `${strings.chapter} ${n + 1}`;
  const chapters = book.chapters.map((c, n) => {
    const html = fillImages(c.html, book.images, (i) => urls[i]);
    const url = ctx.write(`${folder}/${number(n)}.json`, { chapter: n, html });
    // The version makes sure that the browser does not mix chapters of an old and a new file.
    return { title: c.title ?? (c.picture ? strings.cover : name(n)), url: `${url}?v=${version}`, size: c.size };
  });
  const toc = book.toc.map((e) => ({ ...e, title: e.title ?? chapters[e.chapter].title }));
  const { author, language } = book;
  const url = ctx.write(`${folder}/book.json`, { path: rel, title, author, language, toc, chapters });
  return {
    path: rel, title, author, book: `${url}?v=${version}`,
    cover: book.cover && `${ctx.publish(book.cover, `${folder}/cover.webp`)}?v=${version}`,
  };
}

export default {
  icon: '▥',
  window: { title: 'C:\\BOOKS', width: 620, height: 520, x: 230, y: 60 },
  strings: {
    en: {
      label: 'Books', shelf: 'Back to the shelf', contents: 'Contents', text: 'Text settings', previous: 'Previous chapter', next: 'Next chapter',
      smaller: 'Smaller text', larger: 'Larger text', serif: 'Serif', mono: 'Mono', progress: 'Progress in the book', resume: 'Continue reading',
      chapter: 'Chapter', cover: 'Cover',
    },
    de: {
      label: 'Bücher', shelf: 'Zurück zum Regal', contents: 'Inhalt', text: 'Schrift einstellen', previous: 'Voriges Kapitel', next: 'Nächstes Kapitel',
      smaller: 'Kleinere Schrift', larger: 'Größere Schrift', serif: 'Serif', mono: 'Mono', progress: 'Fortschritt im Buch', resume: 'Weiterlesen',
      chapter: 'Kapitel', cover: 'Titelbild',
    },
  },

  async load(ctx) {
    const { esc, list } = ctx.markup;
    const books = [];
    const folders = new Set();
    for (const f of await ctx.listFiles('files', { types: /\.epub$|^README\.txt$/i })) {
      if (!/\.epub$/i.test(f.rel)) continue;
      let book;
      try {
        book = await loadBook(ctx, f);
      } catch (e) {
        const { en, de } = PROBLEMS[e.code] ?? PROBLEMS.broken;
        ctx.warn({ en: `files/${f.rel}: ${en}`, de: `files/${f.rel}: ${de}` });
        continue;
      }
      let length = 10;
      while (folders.has(hash(f.rel).slice(0, length))) length++;
      const id = hash(f.rel).slice(0, length);
      folders.add(id);
      books.push(publishBook(ctx, book, f.rel, `b/${id}`));
    }
    const library = ctx.write('library.json', books);
    return {
      data: { library: `${library}?v=${hash(JSON.stringify(books)).slice(0, 8)}` },
      fallback: list(books.map((b) => esc([b.title, b.author].filter(Boolean).join(' – ')))),
    };
  },
};
