// Reads and checks everything in the content folder.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import YAML from 'yaml';
import { messages, UI } from './messages.mjs';
import { loadTheme, skyColors } from './theme.mjs';
import { plainText, renderMarkdown, resolvePath } from './markdown.mjs';

const require = createRequire(import.meta.url);
const BUILTIN = ['projects', 'socials', 'blog'];
const RESERVED = [...BUILTIN, 'assets', 'media', 'error'];
const SITE_KEYS = ['title', 'url', 'lang', 'description', 'theme', 'background', 'desktop', 'start_windows', 'dont_click', 'strings', 'blocklist'];
const IMAGE = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
const ICONS = { mail: 'M2 4h20v16H2V4zm2 3.2V18h16V7.2l-8 6-8-6zM5.4 6l6.6 5 6.6-5H5.4z' };

export class ContentError extends Error {
  constructor(problems) {
    super(problems.join('\n'));
    this.name = 'ContentError';
    this.problems = problems;
  }
}

// Works even if site.yaml has errors, so that errors appear in the right language.
export async function detectLang(contentDir) {
  if (process.env.LOG_LANG) return process.env.LOG_LANG;
  const raw = await fs.readFile(path.join(contentDir, 'site.yaml'), 'utf8').catch(() => '');
  return raw.match(/^lang:\s*["']?([\w-]+)/m)?.[1] ?? 'en';
}

const isText = (v) => (typeof v === 'string' && v.trim() !== '') || typeof v === 'number';
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hidden = (name) => /^[._]/.test(name) || name.endsWith('~');
const exists = (f) => fs.access(f).then(() => true, () => false);

function safeUrl(value, base) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (/^\/(?!\/)/.test(v)) return base + v;
  try {
    return ['https:', 'http:', 'mailto:', 'tel:', 'matrix:', 'xmpp:'].includes(new URL(v).protocol) ? v : null;
  } catch {
    return null;
  }
}

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

export async function loadContent(contentDir) {
  const t = messages(await detectLang(contentDir));
  const problems = [];
  const warnings = [];
  const media = new Map(); // file in the content folder -> path on the website
  const ctx = { t, problems, warnings };

  const parseYaml = (raw, label, lineOffset = 0) => {
    try {
      return YAML.parse(raw);
    } catch (e) {
      const line = (e.linePos?.[0].line ?? 1) + lineOffset;
      problems.push(t.yaml(label, line, e.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '')));
      if (e.code === 'TAB_AS_INDENT') problems.push(t.hintTab);
      else if (e.code === 'BAD_INDENT') problems.push(t.hintIndent);
      return undefined;
    }
  };

  const readYaml = async (name, optional) => {
    let raw;
    try {
      raw = await fs.readFile(path.join(contentDir, name), 'utf8');
    } catch (e) {
      if (!(optional && e.code === 'ENOENT')) problems.push(t.unreadable(name, e.code));
      return undefined;
    }
    // Some editors empty a file for a moment while saving. Never publish that state.
    if (raw.trim() === '') {
      problems.push(t.empty(name));
      return undefined;
    }
    return parseYaml(raw, name);
  };

  const list = (value, label) => {
    if (value == null) return [];
    if (Array.isArray(value)) return value;
    problems.push(t.list(label));
    return [];
  };
  const number = (value, fallback, min, max, label) => {
    if (value == null) return fallback;
    if (typeof value === 'number' && value >= min && value <= max) return value;
    problems.push(t.number(label, min, max));
    return fallback;
  };
  const checkKeys = (map, allowed, label) => {
    for (const k of Object.keys(map)) if (!allowed.includes(k)) warnings.push(t.unknownKey(label, k));
  };

  /* ---------- site.yaml ---------- */

  let site = await readYaml('site.yaml');
  if (!isMap(site)) {
    if (site !== undefined) problems.push(t.mapping('site.yaml'));
    // Without this file every further message would be a consequential error.
    throw new ContentError(problems);
  }
  checkKeys(site, SITE_KEYS, 'site.yaml');
  if (!isText(site.title)) problems.push(t.required('site.yaml', 'title'));
  let url = '';
  let base = '';
  if (!isText(site.url)) problems.push(t.required('site.yaml', 'url'));
  else if (!/^https?:\/\/[^/\s?#]+(\/[\w.~-]+)*\/?$/.test(site.url)) problems.push(t.siteUrl);
  else {
    url = site.url.replace(/\/$/, '');
    base = new URL(url).pathname.replace(/\/$/, '');
  }

  const lang = String(site.lang ?? 'en');
  const strings = { ...(/^de\b/i.test(lang) ? UI.de : UI.en) };
  if (site.strings != null && !isMap(site.strings)) problems.push(t.mapping('site.yaml: strings'));
  else for (const [k, v] of Object.entries(site.strings ?? {})) {
    if (!Object.hasOwn(strings, k)) warnings.push(t.unknownKey('site.yaml: strings', k));
    else strings[k] = String(v);
  }

  const imageFile = async (name) => {
    const file = path.join(contentDir, name);
    const parts = path.relative(contentDir, file).split(path.sep);
    // Rejects "../x" as well as hidden and "_private" folders.
    if (parts.some(hidden) || !IMAGE.test(name) || !(await exists(file))) return null;
    const target = `/media/${parts.join('/')}`;
    media.set(file, target);
    return base + target.split('/').map(encodeURIComponent).join('/');
  };

  const icon = async (value, label) => {
    if (!isText(value)) return null;
    const v = String(value).trim();
    if (IMAGE.test(v)) {
      const src = await imageFile(path.join('icons', v));
      if (src) return { img: src };
    } else if (/^[a-z0-9]{2,}$/.test(v)) {
      if (Object.hasOwn(ICONS, v)) return { path: ICONS[v] };
      try {
        const svg = await fs.readFile(require.resolve(`simple-icons/icons/${v}.svg`), 'utf8');
        const d = svg.match(/<path d="([^"]+)"/)?.[1];
        if (d) return { path: d };
      } catch { /* reported below */ }
    } else if ([...v].length <= 8 && !/[a-z0-9]{2}/i.test(v)) return { text: v };
    warnings.push(t.icon(label, v));
    return null;
  };

  const theme = loadTheme(site.theme, ctx);

  const bg = typeof site.background === 'string' ? { type: site.background } : site.background ?? {};
  let background = { type: 'color' };
  if (!isMap(bg)) problems.push(t.mapping('site.yaml: background'));
  else {
    const L = 'site.yaml: background';
    checkKeys(bg, ['type', 'density', 'speed', 'pixel_size', 'shooting_stars', 'image', 'tile'], L);
    const type = bg.type ?? 'stars';
    for (const k of ['shooting_stars', 'tile']) if (bg[k] != null && typeof bg[k] !== 'boolean') problems.push(t.bool(`${L}: ${k}`));
    if (type === 'stars') {
      background = {
        type,
        density: number(bg.density, 1, 0, 4, `${L}: density`),
        speed: number(bg.speed, 1, 0, 10, `${L}: speed`),
        pixelSize: number(bg.pixel_size, 0, 2, 12, `${L}: pixel_size`),
        shootingStars: bg.shooting_stars ?? true,
        ...(theme ? skyColors(theme) : {}),
      };
    } else if (type === 'image') {
      const src = isText(bg.image) ? await imageFile(String(bg.image)) : null;
      if (!isText(bg.image)) problems.push(t.required(L, 'image'));
      else if (!src) problems.push(t.file(L, bg.image));
      background = { type, src, tile: bg.tile ?? false };
    } else if (type !== 'color') problems.push(t.oneOf(L, type, ['stars', 'image', 'color']));
  }

  /* ---------- Markdown folders: pages/ and blog/ ---------- */

  const readDocs = async (folder) => {
    const dir = path.join(contentDir, folder);
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (e) {
      if (e.code !== 'ENOENT') problems.push(t.unreadable(`${folder}/`, e.code));
    }
    const docs = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (hidden(entry.name)) continue;
      let id, file, assetDir;
      if (entry.isDirectory()) {
        id = entry.name;
        assetDir = path.join(dir, id);
        file = path.join(assetDir, 'index.md');
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        id = entry.name.slice(0, -3);
        file = path.join(dir, entry.name);
      } else continue;

      const label = path.relative(contentDir, file);
      let raw;
      try {
        raw = (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
      } catch (e) {
        if (e.code === 'ENOENT') warnings.push(t.noIndex(label));
        else problems.push(t.unreadable(label, e.code));
        continue;
      }
      const m = raw.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
      if (!m) {
        problems.push(t.frontMatter(label));
        continue;
      }
      const meta = parseYaml(m[1], label, 1);
      if (meta === undefined) continue;
      if (!isMap(meta)) {
        problems.push(t.mapping(label));
        continue;
      }
      if (meta.draft != null && typeof meta.draft !== 'boolean') {
        problems.push(t.bool(`${label}: draft`));
        continue;
      }
      if (meta.draft === true) continue;
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
        problems.push(t.slug(label, id));
        continue;
      }
      if (docs.some((d) => d.id === id)) {
        problems.push(t.duplicate(label, id));
        continue;
      }
      if (!isText(meta.title)) problems.push(t.required(label, 'title'));
      docs.push({ id, label, meta, assetDir, body: raw.slice(m[0].length), title: String(meta.title ?? '') });
    }
    return docs;
  };

  const pages = [];
  for (const d of await readDocs('pages')) {
    if (RESERVED.includes(d.id)) {
      problems.push(t.reserved(d.label, d.id));
      continue;
    }
    checkKeys(d.meta, ['title', 'window_title', 'icon', 'width', 'height', 'draft', 'description'], d.label);
    const html = renderMarkdown(d.body, d.assetDir ? `${base}/${d.id}` : base, base);
    pages.push({
      ...d, html,
      description: isText(d.meta.description) ? String(d.meta.description) : shorten(plainText(html)),
      width: number(d.meta.width, 440, 260, 1600, `${d.label}: width`),
      height: number(d.meta.height, 330, 160, 1200, `${d.label}: height`),
    });
  }

  let posts = [];
  for (const d of await readDocs('blog')) {
    checkKeys(d.meta, ['title', 'date', 'tags', 'description', 'cover', 'draft'], d.label);
    const date = String(d.meta.date ?? '');
    if (!validDate(date)) problems.push(t.date(d.label));
    const dir = d.assetDir ? `${base}/blog/${d.id}` : `${base}/blog`;
    const html = renderMarkdown(d.body, dir, base);
    posts.push({
      slug: d.id, title: d.title, date, html, assetDir: d.assetDir, label: d.label,
      tags: list(d.meta.tags, `${d.label}: tags`).map(String),
      description: isText(d.meta.description) ? String(d.meta.description) : shorten(plainText(html)),
      cover: isText(d.meta.cover) ? resolvePath(String(d.meta.cover), dir, base) : null,
    });
  }
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

  /* ---------- socials.yaml, projects.yaml ---------- */

  const socials = [];
  for (const [i, s] of list(await readYaml('socials.yaml', true), 'socials.yaml').entries()) {
    const label = `socials.yaml: ${isText(s?.name) ? s.name : `#${i + 1}`}`;
    if (!isMap(s)) {
      problems.push(t.mapping(label));
      continue;
    }
    checkKeys(s, ['name', 'url', 'label', 'icon'], label);
    if (!isText(s.name)) problems.push(t.required(label, 'name'));
    const link = safeUrl(s.url, base);
    if (!link) problems.push(t.link(label));
    socials.push({
      name: String(s.name ?? ''), url: link,
      label: isText(s.label) ? String(s.label) : String(s.url ?? '').replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/, '').replace(/\/$/, ''),
      icon: await icon(s.icon, label),
    });
  }

  const projects = [];
  for (const [i, p] of list(await readYaml('projects.yaml', true), 'projects.yaml').entries()) {
    const label = `projects.yaml: ${isText(p?.name) ? p.name : `#${i + 1}`}`;
    if (!isMap(p)) {
      problems.push(t.mapping(label));
      continue;
    }
    checkKeys(p, ['name', 'url', 'description', 'tags', 'icon'], label);
    if (!isText(p.name)) problems.push(t.required(label, 'name'));
    const link = p.url == null ? null : safeUrl(p.url, base);
    if (p.url != null && !link) problems.push(t.link(label));
    projects.push({
      name: String(p.name ?? ''), url: link,
      description: isText(p.description) ? String(p.description) : '',
      tags: list(p.tags, `${label}: tags`).map(String),
      icon: await icon(p.icon, label),
    });
  }

  /* ---------- Desktop: which icons and windows exist ---------- */

  const DEFAULT_ICON = { projects: '▤', socials: '✶', blog: '✎' };
  const DEFAULT_TITLE = { projects: strings.projects.toUpperCase(), socials: `${strings.socials.toUpperCase()}.LNK`, blog: 'C:\\BLOG' };
  const known = [...pages.map((p) => p.id), ...BUILTIN];
  const apps = [];
  for (const [i, entry] of (site.desktop == null ? known : list(site.desktop, 'site.yaml: desktop')).entries()) {
    const e = isMap(entry) ? entry : { id: entry };
    const label = `site.yaml: desktop: ${isText(e.label ?? e.id) ? e.label ?? e.id : `#${i + 1}`}`;
    checkKeys(e, ['id', 'link', 'label', 'title', 'icon'], label);
    if (e.link != null) {
      const link = safeUrl(e.link, base);
      if (!link) problems.push(t.link(label));
      if (!isText(e.label)) problems.push(t.required(label, 'label'));
      apps.push({ id: `link-${i}`, kind: 'link', label: String(e.label ?? ''), title: '', icon: (await icon(e.icon, label)) ?? { text: '↗' }, url: link });
      continue;
    }
    if (!known.includes(e.id)) {
      problems.push(t.oneOf('site.yaml: desktop', e.id, known));
      continue;
    }
    if (apps.some((a) => a.id === e.id)) {
      problems.push(t.duplicate('site.yaml: desktop', e.id));
      continue;
    }
    const page = pages.find((p) => p.id === e.id);
    const name = String(e.label ?? page?.title ?? strings[e.id]);
    apps.push({
      id: e.id,
      kind: page ? 'page' : e.id,
      label: name,
      title: String(e.title ?? page?.meta.window_title ?? (page ? `${name.toUpperCase()}.TXT` : DEFAULT_TITLE[e.id])),
      icon: (await icon(e.icon ?? page?.meta.icon, page && e.icon == null ? page.label : label)) ?? { text: DEFAULT_ICON[e.id] ?? '▣' },
      ...(page ? { html: page.html, width: page.width, height: page.height, description: page.description, assetDir: page.assetDir, source: page.label } : {}),
    });
  }
  if (!apps.some((a) => a.id === 'blog') && posts.length) {
    warnings.push(t.unusedPosts);
    posts = [];
  }

  const windows = apps.filter((a) => a.kind !== 'link').map((a) => a.id);
  const startWindows = site.start_windows == null ? windows.slice(0, 1) : list(site.start_windows, 'site.yaml: start_windows');
  for (const id of startWindows) if (!windows.includes(id)) problems.push(t.oneOf('site.yaml: start_windows', id, windows));

  let dontClick = [strings.dont_click_answer];
  if (site.dont_click === false) dontClick = [];
  else if (isText(site.dont_click)) dontClick = [String(site.dont_click)];
  else if (Array.isArray(site.dont_click)) dontClick = site.dont_click.map(String);

  /* ---------- Blocklist ---------- */

  let terms = null;
  if (site.blocklist != null) {
    try {
      const raw = await fs.readFile(path.join(contentDir, String(site.blocklist)), 'utf8');
      terms = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    } catch (e) {
      // Strict on purpose: whoever relies on the list must not publish without it.
      problems.push(t.blocklistUnreadable(site.blocklist, e.code));
    }
  }

  if (problems.length) throw new ContentError(problems);

  return {
    t, warnings, posts, theme, media, terms, base,
    apps,
    site: {
      title: String(site.title), url, base, lang, description: String(site.description ?? ''),
      background, strings, dontClick, startWindows, socials, projects,
      apps: apps.map(({ assetDir, source, description, ...a }) => a),
      posts: posts.map(({ slug, title, date, tags, description }) => ({ slug, title, date, tags, description })),
    },
  };
}

function shorten(text) {
  return text.length > 180 ? `${text.slice(0, 177).trimEnd()}…` : text;
}
