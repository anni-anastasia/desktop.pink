// Reads and checks everything in the configs folder.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import YAML from 'yaml';
import { messages, UI } from './messages.mjs';
import { loadTheme, skyColors } from './theme.mjs';
import { createCache } from './cache.mjs';
import { connectHosts, createContext, hidden, importModule, listModules, segment, SLUG, tryMarkdown } from './modules.mjs';
import { isMap, isText, publicSettings, readSettings } from './settings.mjs';

const require = createRequire(import.meta.url);
// Names with their own meaning in the address or in the configs folder.
export const RESERVED = ['assets', 'media', 'error', 'icons'];
export const SITE_KEYS = ['title', 'url', 'lang', 'description', 'theme', 'background', 'desktop', 'hidden', 'start_windows', 'dont_click', 'strings', 'blocklist'];
export const CONFIG_KEYS = ['use', 'enabled', 'label', 'icon', 'description', 'window', 'settings', 'strings'];
// The pattern alone would accept a port like 99999.
export const isSiteUrl = (v) => /^https?:\/\/[^/\s?#]+(\/[\w.~-]+)*\/?$/.test(v) && URL.canParse(v);
export const BACKGROUND_TYPES = ['stars', 'image', 'color'];
export const BACKGROUND_KEYS = ['type', 'density', 'speed', 'pixel_size', 'shooting_stars', 'image', 'tile'];
// pixel_size 0: the browser decides
export const BACKGROUND_LIMITS = {
  density: { min: 0, max: 4, default: 1 }, speed: { min: 0, max: 10, default: 1 }, pixel_size: { min: 2, max: 12, default: 0 },
};
export const WINDOW_LIMITS = { width: { min: 260, max: 1600, default: 440 }, height: { min: 160, max: 1200, default: 330 } };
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

const exists = (f) => fs.access(f).then(() => true, () => false);

// Image in the configs folder: { rel, file }, or null. Rejects "../x" as well as hidden and "_private" folders.
export async function findImage(contentDir, name) {
  const file = path.join(contentDir, name);
  const parts = path.relative(contentDir, file).split(path.sep);
  if (parts.some(hidden) || !IMAGE.test(name) || !(await exists(file))) return null;
  return { rel: parts.join('/'), file };
}

// The value of "icon" becomes { path } (brand name), { img } (image in configs/icons) or { text } (character).
// Returns null if there is no such icon. address({ rel, file }) makes the address of an image.
export async function resolveIcon(value, contentDir, address) {
  if (!isText(value)) return null;
  const v = String(value).trim();
  if (IMAGE.test(v)) {
    const image = await findImage(contentDir, path.join('icons', v));
    return image && { img: address(image) };
  }
  if (/^[a-z0-9]{2,}$/.test(v)) {
    if (Object.hasOwn(ICONS, v)) return { path: ICONS[v] };
    try {
      const svg = await fs.readFile(require.resolve(`simple-icons/icons/${v}.svg`), 'utf8');
      const d = svg.match(/<path d="([^"]+)"/)?.[1];
      return d ? { path: d } : null;
    } catch {
      return null;
    }
  }
  return [...v].length <= 8 && !/[a-z0-9]{2}/i.test(v) ? { text: v } : null;
}

// cfg: { contentDir, modulesDir, cacheDir, url (optional, replaces the address in site.yaml),
//        secrets (optional, Map that receives the keys the modules have read) }
export async function loadContent(cfg) {
  const { contentDir, modulesDir } = cfg;
  const t = messages(await detectLang(contentDir));
  const problems = [];
  const warnings = [];
  const media = new Map(); // path on the website -> file
  const files = new Map(); // path on the website -> text
  const secrets = cfg.secrets ?? new Map(); // name -> value
  const connect = new Set(); // hosts the browser may contact
  const cache = createCache(cfg.cacheDir);
  const ctx = { t, problems, warnings };

  const parseYaml = (raw, label, lineOffset = 0, options = {}) => {
    try {
      return YAML.parse(raw, options);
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
      if (optional && e.code === 'ENOENT') return null;
      problems.push(t.unreadable(name, e.code));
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

  const site = await readYaml('site.yaml', false);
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
  else if (!isSiteUrl(site.url)) problems.push(t.siteUrl);
  else {
    url = String(cfg.url ?? site.url).replace(/\/$/, '');
    base = new URL(url).pathname.replace(/\/$/, '');
  }

  const lang = String(site.lang ?? 'en');
  const strings = { ...(/^de\b/i.test(lang) ? UI.de : UI.en) };
  if (site.strings != null && !isMap(site.strings)) problems.push(t.mapping('site.yaml: strings'));
  else for (const [k, v] of Object.entries(site.strings ?? {})) {
    if (!Object.hasOwn(strings, k)) warnings.push(t.unknownKey('site.yaml: strings', k));
    else strings[k] = String(v);
  }

  const publishImage = ({ rel, file }) => {
    const target = `/media/${rel}`;
    media.set(target, file);
    return base + segment(target);
  };
  const imageFile = async (name) => {
    const image = await findImage(contentDir, name);
    return image && publishImage(image);
  };

  const icon = async (value, label) => {
    const result = await resolveIcon(value, contentDir, publishImage);
    if (!result && isText(value)) warnings.push(t.icon(label, String(value).trim()));
    return result;
  };

  const theme = loadTheme(site.theme, ctx);

  const bg = typeof site.background === 'string' ? { type: site.background } : site.background ?? {};
  let background = { type: 'color' };
  if (!isMap(bg)) problems.push(t.mapping('site.yaml: background'));
  else {
    const L = 'site.yaml: background';
    checkKeys(bg, BACKGROUND_KEYS, L);
    const limited = (key) => {
      const { min, max, default: fallback } = BACKGROUND_LIMITS[key];
      return number(bg[key], fallback, min, max, `${L}: ${key}`);
    };
    const type = bg.type ?? 'stars';
    for (const k of ['shooting_stars', 'tile']) if (bg[k] != null && typeof bg[k] !== 'boolean') problems.push(t.bool(`${L}: ${k}`));
    if (type === 'stars') {
      background = {
        type,
        density: limited('density'),
        speed: limited('speed'),
        pixelSize: limited('pixel_size'),
        shootingStars: bg.shooting_stars ?? true,
        ...(theme ? skyColors(theme) : {}),
      };
    } else if (type === 'image') {
      const src = isText(bg.image) ? await imageFile(String(bg.image)) : null;
      if (!isText(bg.image)) problems.push(t.required(L, 'image'));
      else if (!src) problems.push(t.file(L, bg.image));
      background = { type, src, tile: bg.tile ?? false };
    } else if (type !== 'color') problems.push(t.oneOf(L, type, BACKGROUND_TYPES));
  }

  /* ---------- Modules: every folder with a config.yaml is an icon on the desktop ---------- */

  const available = await listModules(modulesDir);
  const known = [];
  for (const e of await fs.readdir(contentDir, { withFileTypes: true })) {
    if (!e.isDirectory() || hidden(e.name) || e.name === 'icons') continue;
    if (await exists(path.join(contentDir, e.name, 'config.yaml')) || available.includes(e.name)) known.push(e.name);
    else warnings.push(t.noConfig(e.name));
  }
  known.sort();

  const readIds = (value, label) => {
    const ids = [];
    for (const id of list(value, label)) {
      if (!known.includes(id)) problems.push(t.oneOf(label, isMap(id) ? JSON.stringify(id) : id, known));
      else if (ids.includes(id)) problems.push(t.duplicate(label, id));
      else ids.push(id);
    }
    return ids;
  };
  const listed = site.desktop == null ? known : readIds(site.desktop, 'site.yaml: desktop');
  // Active, but without an icon. A name may be in both lists, then it is hidden.
  const iconless = readIds(site.hidden, 'site.yaml: hidden');
  const wanted = [...new Set([...listed, ...iconless])];

  const apps = [];
  let refresh = null;
  for (const id of known) {
    const label = `${id}/config.yaml`;
    if (!SLUG.test(id)) {
      problems.push(t.slug(id, id));
      continue;
    }
    if (RESERVED.includes(id)) {
      problems.push(t.reserved(id, id));
      continue;
    }
    const config = (await readYaml(label, true)) ?? {};
    if (!isMap(config)) {
      problems.push(t.mapping(label));
      continue;
    }
    if (config.enabled != null && typeof config.enabled !== 'boolean') problems.push(t.bool(`${label}: enabled`));
    if (config.enabled === false) continue;
    if (!wanted.includes(id)) {
      warnings.push(t.unlisted(id));
      continue;
    }
    checkKeys(config, CONFIG_KEYS, label);
    const use = config.use ?? id;
    if (!available.includes(use)) {
      problems.push(t.noModule(label, use, available));
      continue;
    }

    try {
      const module = await importModule(modulesDir, use);
      const dir = path.join(contentDir, id);
      const texts = { ...module.strings?.en, ...(/^de\b/i.test(lang) ? module.strings?.de : {}) };
      if (config.strings != null && !isMap(config.strings)) problems.push(t.mapping(`${label}: strings`));
      else for (const [k, v] of Object.entries(config.strings ?? {})) {
        if (!Object.hasOwn(texts, k)) warnings.push(t.unknownKey(`${label}: strings`, k));
        else texts[k] = String(v);
      }

      const fields = module.settings ?? {};
      const before = problems.length;
      const settings = await readSettings(fields, config.settings, `${label}: settings`, {
        t, problems, warnings, base, icon, image: (name) => imageFile(path.join(id, name)),
        markdown: (text) => tryMarkdown(text, `${base}/${id}`, base),
      });
      const win = config.window ?? {};
      if (!isMap(win)) problems.push(t.mapping(`${label}: window`));
      else checkKeys(win, ['title', 'width', 'height'], `${label}: window`);
      const size = (key) => {
        const { min, max, default: fallback } = WINDOW_LIMITS[key];
        return number(win[key], module.window?.[key] ?? fallback, min, max, `${label}: window: ${key}`);
      };
      const width = size('width');
      const height = size('height');
      const name = String(config.label ?? (id === use ? texts.label : null) ?? id);
      const appIcon = (await icon(config.icon, label)) ?? (await icon(module.icon, use)) ?? { text: '▣' };
      if (problems.length > before) continue; // load() can rely on valid settings

      const result = (await module.load?.(createContext({
        id, dir, module, settings, strings: texts,
        core: { t, problems, warnings, base, lang, cache, secrets, media, files, parseYaml, site: { title: String(site.title), url, description: String(site.description ?? '') } },
      }))) ?? {};
      for (const host of connectHosts(module, settings)) connect.add(host);
      const minutes = typeof module.refresh === 'function' ? module.refresh(settings) : module.refresh;
      if (minutes) refresh = Math.min(refresh ?? Infinity, Math.max(1, minutes));

      apps.push({
        id, module: use, label: name, icon: appIcon, width, height,
        title: String(win.title ?? module.window?.title ?? name.toUpperCase()),
        ...(module.window?.x == null ? {} : { x: module.window.x, y: module.window.y }),
        ...(module.subWindow ? { subWindow: module.subWindow } : {}),
        ...(result.link ? { url: result.link } : {}),
        ...(iconless.includes(id) ? { hidden: true } : {}),
        strings: texts,
        settings: publicSettings(fields, settings),
        data: result.data ?? null,
        // Only for the generator:
        description: String(config.description ?? result.description ?? ''),
        fallback: result.fallback ?? '',
        routes: result.routes ?? [],
        head: result.head ?? [],
        homeHead: result.homeHead ?? [],
      });
    } catch (e) {
      problems.push(t.moduleFailed(id, use, e.message));
      if (process.env.DEBUG) console.error(e);
    }
  }
  apps.sort((a, b) => wanted.indexOf(a.id) - wanted.indexOf(b.id));

  const windows = apps.filter((a) => !a.url).map((a) => a.id);
  const startWindows = site.start_windows == null ? windows.filter((id) => !iconless.includes(id)).slice(0, 1) : list(site.start_windows, 'site.yaml: start_windows');
  // A module with a mistake is missing here, that would only be a consequential error.
  if (!problems.length) for (const id of startWindows) if (!windows.includes(id)) problems.push(t.oneOf('site.yaml: start_windows', id, windows));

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
    t, warnings, theme, media, files, terms, secrets, base, apps, cache, refresh, connect: [...connect].sort(),
    site: {
      title: String(site.title), url, base, lang, description: String(site.description ?? ''),
      background, strings, dontClick, startWindows,
      apps: apps.map(({ description, fallback, head, homeHead, routes, ...a }) => ({
        ...a, routes: routes.map(({ path: p, title, windowTitle }) => ({ path: p, title, windowTitle })),
      })),
    },
  };
}
