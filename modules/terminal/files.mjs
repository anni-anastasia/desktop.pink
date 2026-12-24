// The file system: folders are { children: Map, mtime }, files are { text | url, size, mtime }.
// A Map, because a file may have any name, also "__proto__".

export const isDir = (node) => Boolean(node?.children);

/** entries: [{ path: 'home/guest/a.txt', size, mtime, text | url }], from module.mjs */
export function buildTree(entries) {
  const root = { children: new Map(), mtime: 0 };
  for (const { path, ...file } of entries) {
    const parts = path.split('/');
    const name = parts.pop();
    let dir = root;
    dir.mtime = Math.max(dir.mtime, file.mtime);
    for (const part of parts) {
      if (!dir.children.has(part)) dir.children.set(part, { children: new Map(), mtime: 0 });
      dir = dir.children.get(part);
      dir.mtime = Math.max(dir.mtime, file.mtime);
    }
    dir.children.set(name, file);
  }
  return root;
}

export function absolute(s, path) {
  const parts = [];
  for (const part of (path.startsWith('/') ? path : `${s.cwd}/${path}`).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
}

/** The file or folder, or null. */
export function lookup(s, path) {
  if (!path) return null;
  let node = s.root;
  for (const part of absolute(s, path).split('/').filter(Boolean)) {
    node = node.children?.get(part);
    if (!node) return null;
  }
  return path.endsWith('/') && !isDir(node) ? null : node;
}

export const sorted = (dir) => [...dir.children].sort(([a], [b]) => a.replace(/^\./, '').localeCompare(b.replace(/^\./, ''), 'en') || (a < b ? -1 : 1));

/** Wildcards of a file name as a regular expression. chars: [{ c, wild }] */
export const matcher = (chars, flags = '') => new RegExp(
  // Several * in a row mean the same as one, and would make the search very slow.
  `^${chars.filter((x, i) => !(x.wild && x.c === '*' && chars[i - 1]?.wild && chars[i - 1].c === '*'))
    .map(({ c, wild }) => (wild ? (c === '*' ? '.*' : '.') : c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'))).join('')}$`, `su${flags}`);
