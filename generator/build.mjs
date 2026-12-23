// Builds the website into a folder, and publishes it without downtime.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ContentError, detectLang, loadContent } from './content.mjs';
import { messages } from './messages.mjs';
import { renderSite } from './render.mjs';
import { favicon, themeCss } from './theme.mjs';

export { ContentError } from './content.mjs';

const TEXT = /\.(html|json|xml|txt|svg|js|css)$/i;
const KEEP_RELEASES = 3;
const MARKER = '.desktop-pink';

async function write(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}

/* ---------- Checks: blocklist and secrets ---------- */

// Removes invisible characters, so that they cannot hide a term.
const normalize = (s) => s.normalize('NFKC').replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '').toLowerCase();

// Calls visit(name, text) for everything that will be public. "text" is null for images and other media.
async function eachFile(dir, media, visit) {
  const read = async (full, name) => visit(name, TEXT.test(name) ? await fs.readFile(full, 'utf8') : null);
  for (const e of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    const full = path.join(e.parentPath, e.name);
    if (e.isFile()) await read(full, path.relative(dir, full));
    else visit(path.relative(dir, full), null);
  }
  for (const [to, from] of media) await read(from, to.slice(1));
}

async function check(dir, { media, terms, secrets, t }) {
  const hits = new Map();
  const leaks = new Map();
  const add = (map, key, name) => map.set(key, [...(map.get(key) ?? []), name]);
  const keys = [...secrets].map(([name, v]) => [name, [v, encodeURIComponent(v), JSON.stringify(v).slice(1, -1)]]);
  await eachFile(dir, media, (name, text) => {
    for (const [key, forms] of keys) if (forms.some((f) => name.includes(f) || text?.includes(f))) add(leaks, key, name);
    if (!terms?.length) return;
    const haystack = [normalize(name)];
    if (text !== null) {
      haystack.push(normalize(text));
      if (/\.(html|svg|xml|json)$/i.test(name)) haystack.push(normalize(text.replace(/<[^>]*>/g, '')));
    }
    for (const term of terms) if (haystack.some((h) => h.includes(normalize(term)))) add(hits, term, name);
  });
  const short = (list) => list.slice(0, 4).join(', ') + (list.length > 4 ? ` (+${list.length - 4})` : '');
  const problems = [
    ...[...leaks].map(([name, list]) => t.secretLeak(name, short(list))),
    ...[...hits].map(([term, list]) => t.blocked(term, short(list))),
  ];
  if (problems.length) throw new ContentError(problems);
}

/* ---------- Build ---------- */

// Writes everything except media files into "out" and checks the result.
async function generate(cfg, out) {
  const { contentDir, shellDir } = cfg;
  const content = await loadContent(cfg);
  const { t, warnings, theme, apps, media, files, terms, site } = content;
  await fs.cp(shellDir, out, { recursive: true });
  const shell = await fs.readFile(path.join(shellDir, 'index.html'), 'utf8');

  const css = themeCss(theme);
  await write(path.join(out, 'theme.css'), css);
  let faviconPath = '/favicon.svg';
  const own = (await fs.readdir(contentDir)).find((f) => /^favicon\.(svg|png|ico)$/.test(f));
  if (own) {
    faviconPath = `/${own}`;
    await fs.copyFile(path.join(contentDir, own), path.join(out, own));
  } else await write(path.join(out, 'favicon.svg'), favicon(theme));

  for (const [to, text] of files) await write(path.join(out, to), text);
  const themeVersion = createHash('sha256').update(css).digest('hex').slice(0, 8);
  for (const [file, text] of renderSite({ shell, content, themeVersion, faviconPath })) await write(path.join(out, file), text);

  await check(out, content);
  return {
    content,
    result: {
      t, warnings, base: site.base, connect: content.connect, refresh: content.refresh,
      windows: apps.filter((a) => !a.url).length, pages: apps.reduce((n, a) => n + a.routes.length, 0),
      media: media.size, terms: terms && terms.length,
    },
  };
}

async function copyMedia({ media }, out) {
  for (const [to, from] of media) {
    await fs.mkdir(path.dirname(path.join(out, to)), { recursive: true });
    await fs.copyFile(from, path.join(out, to));
  }
}

// Every release links to the same copy, so that large files need their space only once.
async function linkMedia({ media, cache }, out) {
  for (const [to, from] of media) {
    let source = from;
    if (path.dirname(from) !== cache.dir) {
      const { size, mtimeMs } = await fs.stat(from);
      source = await cache.file(['media', from, size, mtimeMs], path.extname(from), (tmp) => fs.copyFile(from, tmp));
    }
    const target = path.join(out, to);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.link(source, target).catch(() => fs.copyFile(source, target));
  }
}

// One-time build into a plain folder, for static hosting.
export async function buildTo(cfg, outDir) {
  const present = await fs.readdir(outDir).catch(() => []);
  if (present.length && !present.includes(MARKER)) {
    throw new ContentError([messages(await detectLang(cfg.contentDir)).outNotEmpty(outDir)]);
  }
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-'));
  try {
    const { result, content } = await generate({ cacheDir: path.join(os.tmpdir(), `desktop-pink-cache-${process.getuid?.() ?? 0}`), ...cfg }, tmp);
    await fs.mkdir(outDir, { recursive: true });
    for (const name of present) await fs.rm(path.join(outDir, name), { recursive: true, force: true });
    await fs.cp(tmp, outDir, { recursive: true });
    await copyMedia(content, outDir);
    await fs.writeFile(path.join(outDir, MARKER), '');
    return result;
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}

async function activate(outDir, id) {
  // A rename is atomic: visitors see either the old or the new version.
  const tmp = path.join(outDir, `.current-${process.pid}`);
  await fs.rm(tmp, { force: true });
  await fs.symlink(path.join('releases', id), tmp);
  await fs.rename(tmp, path.join(outDir, 'current'));
}

// Build for the running web server: every build is a release, "current" points to the active one.
export async function publish(cfg, outDir) {
  const releases = path.join(outDir, 'releases');
  await fs.mkdir(releases, { recursive: true });
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.join(releases, id);
  let result, content;
  try {
    ({ result, content } = await generate({ cacheDir: path.join(outDir, 'cache'), ...cfg }, out));
    await linkMedia(content, out);
    await activate(outDir, id);
  } catch (e) {
    await fs.rm(out, { recursive: true, force: true });
    throw e;
  }
  const old = (await fs.readdir(releases)).sort().slice(0, -KEEP_RELEASES);
  await Promise.all(old.map((r) => fs.rm(path.join(releases, r), { recursive: true, force: true })));
  await content.cache.prune();
  return result;
}

// Shown until the first successful build.
export async function placeholder(outDir, text) {
  if (await fs.access(path.join(outDir, 'current', 'index.html')).then(() => true, () => false)) return;
  await write(path.join(outDir, 'releases', '0-placeholder', 'index.html'),
    `<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>desktop.pink</title></head><body><p>${text}</p></body></html>\n`);
  await activate(outDir, '0-placeholder');
}
