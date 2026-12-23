import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import sharp from 'sharp';
import { buildSite } from '../../generator/testing.mjs';
import { closeTags } from './xml.mjs';
import { openZip } from './zip.mjs';

const png = await sharp({ create: { width: 1600, height: 800, channels: 3, background: '#f0e' } }).png().toBuffer();
const zip = (files) => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : new Uint8Array(v)]))));
const container = '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>';
const page = (body) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title/><style>p{color:red}</style></head><body>${body}</body></html>`;

// items: [id, href, type, properties]
const opf = ({ meta, items, spine, attrs = '', guide = '' }) => `<?xml version="1.0"?>
<opf:package xmlns:opf="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><opf:metadata>${meta}</opf:metadata>
<opf:manifest>${items.map(([id, href, type = 'application/xhtml+xml', props = '']) => `<opf:item id="${id}" href="${href}" media-type="${type}" properties="${props}"/>`).join('')}</opf:manifest>
<opf:spine ${attrs}>${spine.map((s) => `<opf:itemref idref="${s}"/>`).join('')}</opf:spine>${guide}</opf:package>`;

const epub = (files) => zip({ mimetype: 'application/epub+zip', 'META-INF/container.xml': container, ...files });

const epub3 = epub({
  'OPS/book.opf': opf({
    meta: '<dc:title>Fish &amp; Ships</dc:title><dc:creator id="a">Ann Author</dc:creator><dc:creator id="b">Tom Translator</dc:creator>'
      + '<opf:meta property="role" refines="#a">aut</opf:meta><opf:meta property="role" refines="#b">trl</opf:meta><dc:language>en-GB</dc:language>',
    items: [['nav', 'nav.xhtml', undefined, 'nav'], ['cover', 'text/cover.xhtml'], ['one', 'text/chapter%201.xhtml'], ['two', 'text/two.xhtml'], ['pic', 'img/pic.png', 'image/png', 'cover-image']],
    spine: ['cover', 'one', 'two'],
  }),
  'OPS/nav.xhtml': page(`<nav epub:type="landmarks"><ol><li><a href="text/cover.xhtml">Wrong</a></li></ol></nav>
    <nav epub:type="toc"><ol><li><span>Part I</span><ol><li><a href="text/chapter%201.xhtml">One <b>fish</b></a></li><li><a href="text/two.xhtml#mid">Two</a></li></ol></li><li><a href="gone.xhtml">Gone</a></li></ol></nav>`),
  'OPS/text/cover.xhtml': page('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1 1"><image width="1" height="1" xlink:href="../img/pic.png"/></svg>'),
  'OPS/text/chapter 1.xhtml': page('<h1>One</h1><p id="p1"><a id="x"/>Text<a href="two.xhtml#note1">1</a> <a href="#p1">up</a> <a href="https://example.com/">web</a></p><img src="../img/pic.png" alt="A fish"/><img src="../img/gone.png"/>'),
  'OPS/text/two.xhtml': page('<p id="mid">src="@img/0"</p><p id="note1">Note <a href="chapter%201.xhtml#p1">back</a></p>'),
  'OPS/img/pic.png': png,
});

const epub2 = epub({
  'OPS/book.opf': opf({
    meta: '<dc:title>Altes Buch</dc:title><dc:creator opf:role="aut">Berta</dc:creator><dc:language>de</dc:language><opf:meta name="cover" content="pic"/>',
    items: [['ncx', 'toc.ncx', 'application/x-dtbncx+xml'], ['a', 'a.html'], ['b', 'b.html'], ['pic', 'pic.png', 'image/png']],
    spine: ['a', 'b'], attrs: 'toc="ncx"',
  }),
  'OPS/toc.ncx': '<ncx><navMap><navPoint><navLabel><text>Anfang</text></navLabel><content src="a.html"/><navPoint><navLabel><text>Mitte</text></navLabel><content src="a.html#m"/></navPoint></navPoint></navMap></ncx>',
  'OPS/a.html': page('<h2>A</h2><p><a name="m"></a>eins</p>'),
  'OPS/b.html': page('<p>zwei</p>'),
  'OPS/pic.png': png,
});

const evil = epub({
  '../../escape.xhtml': page('<p>ESCAPED</p>'),
  'OPS/book.opf': opf({
    meta: '<dc:title>&lt;img src=x onerror=alert(1)&gt;</dc:title><dc:language>en" onload="x</dc:language>',
    items: [['a', 'a.xhtml'], ['up', '../../escape.xhtml'], ['b', 'b.xhtml'], ['svg', 'x.svg', 'image/svg+xml']],
    spine: ['a', 'up', 'b'],
  }),
  'OPS/a.xhtml': page(`<h1>Start</h1><script>alert(1)</script><script src="x.js"/><p onclick="alert(1)" style="color:red" class="c" id="boot">Hi</p>
    <a href="javascript:alert(1)">1</a><a href="java&#10;script:alert(1)">2</a><a href="data:text/html,x">3</a><a href="//evil.example/">4</a><a href="../../../etc/passwd">5</a>
    <img src="x" onerror="alert(1)"/><img src="https://evil.example/t.png"/><img src="data:image/png;base64,AAAA"/><iframe src="https://evil.example"></iframe>
    <form action="https://evil.example"><input name="q"/><button>go</button></form><object data="x.swf"></object><svg onload="alert(1)"><image href="x.svg"/></svg><base href="https://evil.example"/><link rel="stylesheet" href="https://evil.example/a.css"/>`),
  'OPS/b.xhtml': page('<h2>Next</h2><p>End</p><p hidden="hidden">INVISIBLE</p>'),
  'OPS/x.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><script>alert(1)</script><rect width="40" height="20"/></svg>',
});

const drm = (algorithm) => epub({
  'META-INF/encryption.xml': `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/></enc:EncryptedData></encryption>`,
  'OPS/book.opf': opf({ meta: '<dc:title>Locked</dc:title>', items: [['a', 'a.xhtml']], spine: ['a'] }),
  'OPS/a.xhtml': page('<p>x</p>'),
});

const build = async (files, extra = {}) => {
  const s = await buildSite({ 'books/config.yaml': 'use: books\n', ...Object.fromEntries(Object.entries(files).map(([k, v]) => [`books/files/${k}`, v])), ...extra });
  const json = async (url) => JSON.parse(await s.read(url.replace(/\?.*/, '')));
  const shelf = await json(s.app('books').data.library);
  const open = async (path) => {
    const entry = shelf.find((b) => b.path === path);
    const book = await json(entry.book);
    return { entry, book, pages: await Promise.all(book.chapters.map(async (c) => (await json(c.url)).html)) };
  };
  return { ...s, shelf, open };
};

test('EPUB 3: metadata, contents, links and pictures', async () => {
  const s = await build({ 'sea/fish.epub': epub3, 'README.txt': 'hello' });
  assert.deepEqual(s.warnings, []);
  assert.equal(s.shelf.length, 1);
  const { entry, book, pages } = await s.open('sea/fish.epub');
  assert.equal(entry.title, 'Fish & Ships');
  assert.equal(entry.author, 'Ann Author');
  assert.equal(book.language, 'en-GB');
  assert.deepEqual(book.toc, [
    { title: 'Part I', level: 0, chapter: 1, id: null }, { title: 'One fish', level: 1, chapter: 1, id: null }, { title: 'Two', level: 1, chapter: 2, id: 'mid' },
  ]);
  assert.deepEqual(book.chapters.map((c) => c.title), ['Cover', 'Part I', 'Two']);
  assert.match(pages[0], /^<img src="\/books\/b\/\w+\/img-001\.webp" width="1400" height="700" loading="lazy" alt="" \/>$/);
  assert.match(pages[1], /<a id="bk-x"><\/a>Text<a href="#ch=2&amp;id=note1">1<\/a> <a href="#ch=1&amp;id=p1">up<\/a>/);
  assert.match(pages[1], /<a href="https:\/\/example\.com\/" target="_blank" rel="noopener noreferrer">/);
  assert.equal(pages[1].match(/<img/g).length, 1);
  assert.match(pages[1], /alt="A fish"/);
  assert.match(pages[2], /<p id="bk-mid">src="@img\/0"<\/p>/);
  const cover = await sharp(await s.read(entry.cover.replace(/\?.*/, ''), null)).metadata();
  assert.deepEqual([cover.format, cover.width], ['webp', 320]);
  const files = await s.files();
  assert.ok(!files.some((f) => /\.epub$|README/.test(f)));
  assert.match(await s.read('index.html'), /Fish &amp; Ships – Ann Author/);
});

test('EPUB 2: contents from toc.ncx, German texts', async () => {
  const s = await build({ 'alt.epub': epub2 }, { 'site.yaml': 'title: T\nurl: https://example.org\nlang: de\n' });
  const { entry, book, pages } = await s.open('alt.epub');
  assert.equal(s.app('books').label, 'Bücher');
  assert.equal(entry.author, 'Berta');
  assert.ok(entry.cover);
  assert.deepEqual(book.toc.map((e) => [e.title, e.level, e.chapter, e.id]), [['Anfang', 0, 0, null], ['Mitte', 1, 0, 'm']]);
  assert.match(pages[0], /<a id="bk-m"><\/a>eins/);
  assert.equal(book.chapters[1].title, 'Anfang'); // continues the chapter before
});

test('nothing dangerous gets out of a malicious book', async () => {
  const s = await build({ 'evil.epub': evil });
  const { book, pages } = await s.open('evil.epub');
  const html = pages.join('\n');
  assert.doesNotMatch(html, /<(script|style|iframe|form|input|button|object|svg|base|link)|\son\w+=|javascript:|data:|evil\.example|passwd|style=|class=|ESCAPED|INVISIBLE|id="boot"/i);
  assert.match(html, /<p id="bk-boot">Hi<\/p>/);
  assert.match(html, /<a>1<\/a><a>2<\/a><a>3<\/a><a>4<\/a><a>5<\/a>/);
  assert.equal(html.match(/<img/g).length, 1); // the SVG, as a WebP picture
  assert.equal(book.language, null);
  assert.deepEqual(book.toc.map((e) => [e.title, e.chapter, e.id]), [['Start', 0, '-h0'], ['Next', 1, '-h0']]);
  assert.ok((await s.files()).every((f) => !/escape|passwd|\.svg$/.test(f) || f === 'favicon.svg'));
  assert.doesNotMatch(await s.read('index.html'), /<img src=x/);
});

test('copy protection, damaged and foreign files only warn', async () => {
  const s = await build({
    'drm.epub': drm('http://www.w3.org/2001/04/xmlenc#aes128-cbc'), 'fonts.epub': drm('http://www.idpf.org/2008/embedding'),
    'broken.epub': 'this is no zip', 'half.epub': epub3.subarray(0, 900), 'other.epub': zip({ 'a.txt': 'x' }), 'notes.pdf': 'x',
  });
  assert.deepEqual(s.shelf.map((b) => b.path), ['fonts.epub']);
  assert.equal(s.warnings.length, 5);
  assert.ok(s.warnings.some((w) => /drm\.epub.*DRM/.test(w)));
  for (const name of ['broken.epub', 'half.epub', 'other.epub']) assert.ok(s.warnings.some((w) => w.includes(name) && /damaged/.test(w)), name);
  assert.ok(s.warnings.some((w) => w.includes('notes.pdf')));
});

test('limits against zip bombs are checked before unpacking', () => {
  const limits = { file: 1e6, total: 1e6, text: 1e6, entries: 5 };
  const large = { code: 'large' };
  assert.throws(() => openZip(new Uint8Array(zip({ 'a.xhtml': Buffer.alloc(2e6) })), limits), large);
  assert.throws(() => openZip(new Uint8Array(zip(Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`${n}.xhtml`, 'x'])))), limits), large);
  assert.equal(openZip(new Uint8Array(zip({ '../a.xhtml': 'x', 'b.xhtml': 'y' })), limits).bytes('a.xhtml'), undefined);
});

test('XHTML tags without content are closed', () => {
  assert.equal(closeTags('<a id="x"/>b<br/><title/>'), '<a id="x"></a>b<br/><title></title>');
});
