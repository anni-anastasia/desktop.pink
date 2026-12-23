// Turns a chapter of an EPUB into safe HTML. Links and pictures get addresses the reader understands.
import sanitizeHtml from 'sanitize-html';
import { closeTags, tidy } from './xml.mjs';

const LANG = /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i;
export const validLang = (s) => (LANG.test(s ?? '') ? s : null);

// Every id gets a prefix, so that it cannot collide with the desktop. view.tsx uses the same one.
const PREFIX = 'bk-';
const RENAME = { image: 'img', article: 'section', main: 'section', center: 'div', tt: 'code', strike: 's' };
const HEADING = /^h[1-3]$/;

const options = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'section', 'aside', 'header', 'footer', 'figure', 'figcaption',
    'br', 'hr', 'blockquote', 'pre', 'code', 'kbd', 'samp', 'var', 'em', 'i', 'strong', 'b', 'u', 's', 'small', 'big', 'sub', 'sup',
    'cite', 'q', 'dfn', 'abbr', 'mark', 'del', 'ins', 'time', 'bdi', 'bdo', 'ruby', 'rt', 'rp', 'address', 'a', 'img',
    'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    '*': ['id', 'lang', 'dir', 'title', 'hidden'], // hidden: see exclusiveFilter
    a: ['href', 'target', 'rel'], img: ['src', 'alt'], ol: ['start'], li: ['value'], th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  nonTextTags: ['script', 'style', 'title', 'textarea', 'option', 'noscript', 'template', 'iframe', 'object', 'audio', 'video', 'desc', 'metadata'],
  exclusiveFilter: ({ attribs }) => attribs.hidden !== undefined,
  nestingLimit: 100,
};

const plain = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

// find(href) looks up a file in the archive, chapterOf(file) is its number, imageOf(file) the number of a picture.
// Pictures become <img src="@img/3" …>, see fillImages().
export function cleanChapter(source, { find, chapterOf, imageOf }) {
  let count = 0;
  const link = (value) => {
    const href = value.replace(/[\u0000-\u0020]+/g, '');
    if (/^(https?:\/\/|mailto:)/i.test(href)) return /^http/i.test(href) ? { href, target: '_blank', rel: 'noopener noreferrer' } : { href };
    if (!href || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return {};
    const hit = find(value);
    const chapter = hit ? chapterOf(hit.file) : undefined;
    return chapter === undefined ? {} : { href: `#ch=${chapter}${hit.id ? `&id=${encodeURIComponent(hit.id)}` : ''}` };
  };
  const transform = (name, a) => {
    const tagName = RENAME[name] ?? name;
    const { title, dir, start, value, colspan, rowspan, hidden } = a;
    const attribs = { title, start, value, colspan, rowspan, hidden };
    if (tagName === 'img') {
      const src = a.src ?? a['xlink:href'] ?? a.href ?? '';
      const hit = /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src.trim()) ? null : find(src);
      const image = hit?.file ? imageOf(hit.file) : undefined;
      if (image === undefined) return { tagName: 'missing', attribs: {} }; // not in allowedTags, so it disappears
      // fillImages() expects "src" at the start.
      return { tagName, attribs: { src: `@img/${image}`, alt: a.alt ?? '' } };
    }
    if (tagName === 'a' && a.href) Object.assign(attribs, link(a.href));
    const id = a.id || (tagName === 'a' && a.name) || (HEADING.test(tagName) ? `-h${count++}` : '');
    if (id) attribs.id = PREFIX + id;
    const lang = validLang(a.lang ?? a['xml:lang']);
    if (lang) attribs.lang = lang;
    if (/^(ltr|rtl)$/i.test(dir ?? '')) attribs.dir = dir;
    for (const k of Object.keys(attribs)) if (attribs[k] === undefined) delete attribs[k];
    return { tagName, attribs };
  };
  const html = sanitizeHtml(closeTags(source), { ...options, transformTags: { '*': transform } }).trim();
  const headings = [...html.matchAll(/<h([1-3])\b[^>]*? ?id="bk-([^"]*)"[^>]*>(.*?)<\/h\1>/gs)]
    .map((m) => ({ level: Number(m[1]) - 1, id: plain(m[2]), title: tidy(plain(m[3])) }))
    .filter((h) => h.title);
  return { html, headings, size: plain(html).replace(/\s+/g, ' ').trim().length };
}

// images[n] is { width, height, … } or null. "<" is escaped in texts, so this only finds real pictures.
export const fillImages = (html, images, url) => html.replace(/<img src="@img\/(\d+)"/g, (_, n) => {
  const { width, height } = images[n] ?? {};
  return width ? `<img src="${url(Number(n))}" width="${width}" height="${height}" loading="lazy"` : '<img hidden';
});
