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

const ASSETS = /\.(png|jpe?g|webp|gif|avif|svg|mp4|webm|mp3|ogg|pdf|txt|zip)$/i;
const TEXT = /\.(html|json|xml|txt|svg|js|css)$/i;
const KEEP_RELEASES = 3;
const MARKER = '.desktop-pink';

async function write(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}

async function copyAssets(from, to, label, { t, warnings }) {
  for (const e of await fs.readdir(from, { withFileTypes: true })) {
    if (/^[._]/.test(e.name) || e.name.endsWith('~') || e.name.endsWith('.md')) continue;
    if (e.isDirectory()) await copyAssets(path.join(from, e.name), path.join(to, e.name), `${label}/${e.name}`, { t, warnings });
    else if (e.isFile() && ASSETS.test(e.name)) {
      await fs.mkdir(to, { recursive: true });
      await fs.copyFile(path.join(from, e.name), path.join(to, e.name));
    } else warnings.push(t.fileType(`${label}/${e.name}`));
  }
}

/* ---------- Blocklist ---------- */

// Removes invisible characters, so that they cannot hide a term.
const normalize = (s) => s.normalize('NFKC').replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '').toLowerCase();

async function checkBlocklist(dir, terms, t) {
  const hits = new Map();
  for (const e of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    const full = path.join(e.parentPath, e.name);
    const rel = path.relative(dir, full);
    const haystack = [normalize(rel)];
    if (e.isFile() && TEXT.test(e.name)) {
      const text = await fs.readFile(full, 'utf8');
      haystack.push(normalize(text));
      if (/\.(html|svg|xml)$/i.test(e.name)) haystack.push(normalize(text.replace(/<[^>]*>/g, '')));
    }
    for (const term of terms) {
      if (haystack.some((h) => h.includes(normalize(term)))) hits.set(term, [...(hits.get(term) ?? []), rel]);
    }
  }
  if (hits.size) {
    throw new ContentError([...hits].map(([term, files]) =>
      t.blocked(term, files.slice(0, 4).join(', ') + (files.length > 4 ? ` (+${files.length - 4})` : ''))));
  }
}

/* ---------- Build ---------- */

async function generate({ contentDir, shellDir }, out) {
  const content = await loadContent(contentDir);
  const { t, warnings, theme, posts, apps, media, terms, site } = content;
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

  for (const a of apps) if (a.assetDir) await copyAssets(a.assetDir, path.join(out, a.id), path.dirname(a.source), content);
  for (const p of posts) if (p.assetDir) await copyAssets(p.assetDir, path.join(out, 'blog', p.slug), path.dirname(p.label), content);
  for (const [from, to] of media) {
    await fs.mkdir(path.dirname(path.join(out, to)), { recursive: true });
    await fs.copyFile(from, path.join(out, to));
  }
  const themeVersion = createHash('sha256').update(css).digest('hex').slice(0, 8);
  for (const [file, text] of renderSite({ shell, content, themeVersion, faviconPath })) await write(path.join(out, file), text);

  if (terms) await checkBlocklist(out, terms, t);
  return {
    t, warnings, base: site.base, windows: apps.filter((a) => a.kind !== 'link').length,
    posts: posts.length, projects: site.projects.length, socials: site.socials.length, terms: terms && terms.length,
  };
}

// One-time build into a plain folder, for static hosting.
export async function buildTo(cfg, outDir) {
  const present = await fs.readdir(outDir).catch(() => []);
  if (present.length && !present.includes(MARKER)) {
    throw new ContentError([messages(await detectLang(cfg.contentDir)).outNotEmpty(outDir)]);
  }
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-'));
  try {
    const result = await generate(cfg, tmp);
    await fs.mkdir(outDir, { recursive: true });
    for (const name of present) await fs.rm(path.join(outDir, name), { recursive: true, force: true });
    await fs.cp(tmp, outDir, { recursive: true });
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
  let result;
  try {
    result = await generate(cfg, out);
    await activate(outDir, id);
  } catch (e) {
    await fs.rm(out, { recursive: true, force: true });
    throw e;
  }
  const old = (await fs.readdir(releases)).sort().slice(0, -KEEP_RELEASES);
  await Promise.all(old.map((r) => fs.rm(path.join(releases, r), { recursive: true, force: true })));
  return result;
}

// Shown until the first successful build.
export async function placeholder(outDir, text) {
  if (await fs.access(path.join(outDir, 'current', 'index.html')).then(() => true, () => false)) return;
  await write(path.join(outDir, 'releases', '0-placeholder', 'index.html'),
    `<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>desktop.pink</title></head><body><p>${text}</p></body></html>\n`);
  await activate(outDir, '0-placeholder');
}
