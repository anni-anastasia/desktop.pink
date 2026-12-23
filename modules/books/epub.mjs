// Reads EPUB 2 and 3: META-INF/container.xml -> package file -> chapters, contents and cover.
import { cleanChapter, validLang } from './chapter.mjs';
import { all, kids, parseTree, textOf } from './xml.mjs';
import { BookError, openZip } from './zip.mjs';

const FONT_ONLY = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'];
const attr = (node, name) => node.attrs[name] ?? Object.entries(node.attrs).find(([k]) => k.endsWith(`:${name}`))?.[1] ?? '';
const words = (s) => (s ?? '').split(/\s+/);

function checkDrm(zip) {
  const source = zip.text('META-INF/encryption.xml');
  if (!source) return;
  for (const data of all(parseTree(source), 'encrypteddata')) {
    const [method] = kids(data, 'encryptionmethod');
    if (!FONT_ONLY.includes(method?.attrs.Algorithm)) throw new BookError('drm');
  }
}

// Authors only, if the book says who is an author and who is a translator or editor.
function authors(meta) {
  const refined = new Map(kids(meta, 'meta').filter((m) => m.attrs.property === 'role').map((m) => [m.attrs.refines, textOf(m)]));
  const people = kids(meta, 'creator').map((c) => ({ name: textOf(c), role: attr(c, 'role') || refined.get(`#${c.attrs.id}`) }));
  const main = people.filter((p) => p.role === 'aut');
  return [...new Set((main.length ? main : people).map((p) => p.name).filter(Boolean))].join(', ');
}

/* ---------- Contents: [{ title, level, chapter, id }] ---------- */

function navEntries(source) {
  const root = parseTree(source, { html: true });
  const navs = all(root, 'nav');
  const nav = navs.find((n) => words(n.attrs['epub:type']).includes('toc')) ?? navs[0];
  const entries = [];
  const walk = (list, level) => {
    for (const li of kids(list, 'li')) {
      const label = li.children.find((c) => c.name === 'a' || c.name === 'span');
      if (label) entries.push({ title: textOf(label), href: label.attrs.href, level });
      for (const ol of kids(li, 'ol')) walk(ol, level + 1);
    }
  };
  const [list] = nav ? all(nav, 'ol') : [];
  if (list) walk(list, 0);
  return entries;
}

function ncxEntries(source) {
  const entries = [];
  const walk = (node, level) => {
    for (const point of kids(node, 'navpoint')) {
      entries.push({ title: textOf(kids(point, 'navlabel')[0]), href: kids(point, 'content')[0]?.attrs.src, level });
      walk(point, level + 1);
    }
  };
  walk(all(parseTree(source), 'navmap')[0], 0);
  return entries;
}

function resolveEntries(entries, from, zip, chapterOf) {
  const list = entries.slice(0, 5000).map(({ title, href, level }) => {
    const hit = href ? zip.find(href, from) : null;
    return { title, level: Math.min(level, 5), chapter: hit ? chapterOf(hit.file) : undefined, id: hit?.id || null };
  });
  // "Part one" often has no address of its own: it leads to its first chapter.
  for (let i = list.length - 2; i >= 0; i--) {
    const next = list[i + 1];
    if (list[i].chapter === undefined && next.level > list[i].level) Object.assign(list[i], { chapter: next.chapter, id: next.id });
  }
  return list.filter((e) => e.title && e.chapter !== undefined);
}

/* ---------- Book ---------- */

// Returns { zip, title, author, language, cover, images, toc, chapters }. "images" and "cover" are paths in the archive.
export function readEpub(data, limits) {
  const zip = openZip(data, limits);
  checkDrm(zip);
  const container = zip.text('META-INF/container.xml');
  const rootfile = container && all(parseTree(container), 'rootfile').map((r) => zip.find(r.attrs['full-path'], '')?.file).find(Boolean);
  if (!rootfile) throw new BookError('broken', 'META-INF/container.xml');
  const opf = parseTree(zip.text(rootfile));
  const [meta] = all(opf, 'metadata');
  const [spine] = all(opf, 'spine');
  const manifest = all(opf, 'item').map(({ attrs: a }) => ({
    id: a.id, type: a['media-type'] ?? '', props: words(a.properties), file: a.href ? zip.find(a.href, rootfile)?.file : undefined,
  })).filter((i) => i.file && i.file !== rootfile);
  const items = new Map(manifest.map((i) => [i.id, i]));

  // Pages outside of the reading order, for example notes, come last.
  const refs = kids(spine, 'itemref');
  const files = [...new Set([...refs.filter((r) => r.attrs.linear !== 'no'), ...refs.filter((r) => r.attrs.linear === 'no')]
    .map((r) => items.get(r.attrs.idref)).filter((i) => i && /html/i.test(i.type)).map((i) => i.file))];
  if (!files.length) throw new BookError('empty');
  const numbers = new Map(files.map((f, i) => [f, i]));
  const chapterOf = (file) => numbers.get(file);

  const images = [];
  const imageOf = (file) => {
    if (!images.includes(file)) images.push(file);
    return images.indexOf(file);
  };
  const read = (file) => cleanChapter(zip.text(file), { find: (href) => zip.find(href, file), chapterOf, imageOf });
  const pages = files.map(read);
  if (!pages.some((p) => p.size || p.html.includes('<img'))) throw new BookError('empty');

  const nav = manifest.find((i) => i.props.includes('nav'));
  const ncx = items.get(spine.attrs.toc) ?? manifest.find((i) => i.type === 'application/x-dtbncx+xml');
  let toc = nav ? resolveEntries(navEntries(zip.text(nav.file)), nav.file, zip, chapterOf) : [];
  if (!toc.length && ncx) toc = resolveEntries(ncxEntries(zip.text(ncx.file)), ncx.file, zip, chapterOf);
  const listed = toc.length > 0;

  let last = null;
  const chapters = pages.map(({ html, headings, size }, i) => {
    const picture = i === 0 && size < 2 && html.includes('<img');
    // A chapter can be split into several files: the next ones keep its title.
    last = toc.find((e) => e.chapter === i)?.title ?? headings[0]?.title ?? (listed ? last : null);
    return { title: last, picture, size, html };
  });
  if (!listed) {
    toc = pages.flatMap(({ headings }, chapter) => (headings.length
      ? headings.map((h) => ({ ...h, chapter }))
      : [{ title: null, level: 0, chapter, id: null }]));
  }

  // The cover is marked in three different ways, otherwise it is the picture on the first page.
  const named = kids(meta, 'meta').find((m) => m.attrs.name === 'cover')?.attrs.content;
  const guide = all(opf, 'reference').find((r) => r.attrs.type === 'cover')?.attrs.href;
  const page = guide ? chapterOf(zip.find(guide, rootfile)?.file) : undefined;
  const firstImage = (html) => images[/<img src="@img\/(\d+)"/.exec(html ?? '')?.[1]];
  const marked = manifest.find((i) => i.props.includes('cover-image')) ?? items.get(named) ?? manifest.find((i) => named && i.file.endsWith(named));
  const cover = (/^image\//.test(marked?.type ?? '') ? marked.file : null)
    ?? firstImage(pages[page]?.html) ?? (chapters[0].picture ? firstImage(chapters[0].html) : null) ?? null;

  return {
    zip, cover, images, toc, chapters,
    title: kids(meta, 'title').map(textOf).find(Boolean) ?? '',
    author: authors(meta),
    language: kids(meta, 'language').map((l) => validLang(textOf(l))).find(Boolean) ?? null,
  };
}
