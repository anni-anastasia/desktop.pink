// Names and sizes of files. Plain JavaScript, so that the tests can use it.
export const join = (...parts) => parts.filter(Boolean).join('/');
export const extension = (name) => /\.[^./]+$/.exec(name)?.[0].toLowerCase() ?? '';
export const isImage = (name) => /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(name);
export const accepts = (accept, name) => !accept?.length || accept.includes(extension(name));
const fold = (name) => name.normalize('NFC').toLowerCase().normalize('NFC');
export const findName = (names, name) => names.find((n) => fold(n) === fold(name));

const parts = (name) => {
  const { length } = extension(name);
  return length ? [name.slice(0, -length), name.slice(-length)] : [name, ''];
};
const bytes = (s) => new TextEncoder().encode(s).length;

/** A name the server accepts, as close to the original as possible. */
export function cleanName(name) {
  const clean = name.toWellFormed().normalize('NFC').replace(/[\0-\x1f\x7f-\x9f\\/:]/g, '-').replace(/\s+/g, ' ').replace(/^[._\s]+/, '').replace(/[~\s]+$/, '') || 'file';
  const [first, ext] = parts(clean);
  let stem = first;
  while (bytes(stem + ext) > 200 && stem) stem = [...stem].slice(0, -1).join('');
  return stem + ext;
}

/** "photo.png" → "photo-2.png" if the first one is taken. */
export function freeName(names, name) {
  const [stem, ext] = parts(name);
  let next = name;
  for (let n = 2; findName(names, next); n++) next = `${stem}-${n}${ext}`;
  return next;
}

const TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif', 'image/svg+xml': '.svg' };
/** Browsers call every image from the clipboard "image.png". */
export function pastedName(name, type, now = new Date()) {
  if (name && !/^image\.\w+$/i.test(name)) return cleanName(name);
  const two = (n) => String(n).padStart(2, '0');
  const time = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate()), two(now.getHours()) + two(now.getMinutes()) + two(now.getSeconds())].join('-');
  return `image-${time}${TYPES[type] ?? (extension(name ?? '') || '.png')}`;
}

/** For Markdown: only what would end the address or change its meaning. */
export const encodeAddress = (path) => path.replace(/[\s%()<>?#&"'\\[\]`]/g, (c) => encodeURIComponent(c).replace(/^[()']$/, (x) => `%${x.charCodeAt(0).toString(16).toUpperCase()}`));

export function formatSize(size, lang = 'en') {
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = 0;
  let value = size;
  while (value >= 1000 && n < units.length - 1) { value /= 1024; n += 1; }
  return `${value.toLocaleString(lang, { maximumFractionDigits: n && value < 10 ? 1 : 0 })} ${units[n]}`;
}
