// Finds the modules, and gives each of them the tools to load its content.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MarkdownError, renderMarkdown, plainText, resolvePath } from './markdown.mjs';
import * as markup from './markup.mjs';
import { isMap, isText, safeUrl, validDate } from './settings.mjs';

export const hidden = (name) => /^[._]/.test(name) || name.endsWith('~');
export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ORIGIN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/;
const PUBLIC_FILES = /\.(png|jpe?g|webp|gif|avif|svg|mp4|webm|mp3|ogg|pdf|txt|zip)$/i;

export async function listModules(modulesDir) {
  const found = [];
  for (const e of await fs.readdir(modulesDir, { withFileTypes: true }).catch(() => [])) {
    if (!e.isDirectory() || hidden(e.name)) continue;
    if (await fs.access(path.join(modulesDir, e.name, 'module.mjs')).then(() => true, () => false)) found.push(e.name);
  }
  return found.sort();
}

// import() does not say where a syntax error is, but "node --check" does.
async function findSyntaxError(dir) {
  for (const f of (await fs.readdir(dir, { recursive: true })).filter((n) => n.endsWith('.mjs')).sort()) {
    const text = await new Promise((resolve) => {
      execFile(process.execPath, ['--check', path.join(dir, f)], (e, _, stderr) => resolve(e ? stderr : ''));
    });
    const line = /:(\d+)\r?\n/.exec(text)?.[1];
    const reason = /^SyntaxError: (.*)$/m.exec(text)?.[1];
    if (line && reason) return `${f}, line ${line}: ${reason}`;
  }
  return null; // for example a missing export
}

export async function importModule(modulesDir, name) {
  const { default: module } = await import(pathToFileURL(path.join(modulesDir, name, 'module.mjs')).href).catch(async (e) => {
    if (e instanceof SyntaxError) e.message = await findSyntaxError(path.join(modulesDir, name)) ?? e.message;
    throw e;
  });
  if (!isMap(module)) throw new Error('module.mjs has no "export default { … }"');
  return module;
}

export const shorten = (text) => (text.length > 180 ? `${text.slice(0, 177).trimEnd()}…` : text);

export const segment = (p) => p.split('/').map(encodeURIComponent).join('/');

// Checking the names in a header takes longer the more there are, so a huge one would block everything for minutes.
export const HEADER_LIMITS = { size: 64 * 1024, aliases: 20 };

// null if the text cannot be converted.
export function tryMarkdown(...args) {
  try {
    return renderMarkdown(...args);
  } catch (e) {
    if (e instanceof MarkdownError) return null;
    throw e;
  }
}

// Everything a module may use in load(ctx). MODULES.md describes it for authors.
export function createContext({ id, dir, module, settings, strings, core }) {
  const { t, problems, warnings, base, lang, site, cache, secrets, media, files, parseYaml } = core;
  const say = (m) => (typeof m === 'string' ? m : (/^de\b/i.test(lang) ? m.de : null) ?? m.en);
  const where = (rel) => path.join(id, rel);
  const target = (rel) => (rel.startsWith('/') ? rel : `/${id}/${rel}`);

  // Path in the folder of this config. Rejects "../x" as well as hidden and "_private" files.
  const resolve = (rel) => {
    const file = path.resolve(dir, rel);
    const inside = path.relative(dir, file);
    if (inside.startsWith('..') || path.isAbsolute(inside) || (inside && inside.split(path.sep).some(hidden))) return null;
    return file;
  };
  const claim = (to) => {
    if (media.has(to) || files.has(to)) problems.push(t.duplicate(id, to));
  };

  const ctx = {
    id, dir, base, lang, site, settings, strings, markup,
    url: (rel = '') => `${base}/${id}${rel ? `/${segment(rel)}` : ''}`,
    error: (m) => { problems.push(`${id}: ${say(m)}`); },
    warn: (m) => { warnings.push(`${id}: ${say(m)}`); },
    // "label" is the name of the file for messages.
    markdown(text, folder = '', label = id) {
      const html = tryMarkdown(text, ctx.url(folder), base);
      if (html === null) problems.push(t.markdown(label));
      return html ?? '';
    },
    plainText, shorten, safeUrl: (v) => safeUrl(v, base), validDate,
    resolveLink: (src, folder = '') => resolvePath(src, ctx.url(folder), base),

    // Text of a file in the config folder, null if it does not exist.
    async readText(rel) {
      const file = resolve(rel);
      if (!file) return null;
      try {
        return (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
      } catch (e) {
        if (e.code !== 'ENOENT') problems.push(t.unreadable(where(rel), e.code));
        return null;
      }
    },

    // All visible files below a folder: [{ rel, file, size, mtime }]. "rel" is relative to the folder and uses "/".
    async listFiles(folder = '', { types } = {}) {
      const root = resolve(folder);
      const found = [];
      const walk = async (current, rel) => {
        const entries = await fs.readdir(current, { withFileTypes: true }).catch((e) => {
          if (e.code !== 'ENOENT') problems.push(t.unreadable(where(path.join(folder, rel)), e.code));
          return [];
        });
        entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        for (const e of entries) {
          if (hidden(e.name)) continue;
          const next = rel ? `${rel}/${e.name}` : e.name;
          const file = path.join(current, e.name);
          if (e.isDirectory()) await walk(file, next);
          else if (!e.isFile()) continue;
          else if (types && !types.test(e.name)) warnings.push(t.fileType(where(path.join(folder, next))));
          else {
            const { size, mtimeMs } = await fs.stat(file);
            found.push({ rel: next, file, size, mtime: Math.round(mtimeMs) });
          }
        }
      };
      if (root) await walk(root, '');
      return found;
    },

    // Publishes a file of the config folder or the cache as /<id>/<to>. Returns the address.
    publish(file, to) {
      const at = target(to);
      claim(at);
      media.set(at, file);
      return base + segment(at);
    },
    // Publishes a folder with images and downloads, but no Markdown or YAML.
    async publishFolder(folder, to = folder) {
      const all = (await ctx.listFiles(folder)).filter((f) => !/\.(md|ya?ml)$/i.test(f.rel));
      for (const f of all) {
        if (!PUBLIC_FILES.test(f.rel)) warnings.push(t.fileType(where(path.join(folder, f.rel))));
        else ctx.publish(f.file, path.posix.join(to || '.', f.rel));
      }
    },
    // Publishes generated text. "/x" is relative to the website, "x" to this module. Returns the address.
    write(to, content) {
      const at = target(to);
      claim(at);
      files.set(at, typeof content === 'string' ? content : JSON.stringify(content));
      return base + segment(at);
    },
    // cached(parts, '.webp', async (tmpFile) => …) creates a file only once and returns its path.
    cached: (parts, ext, make) => cache.file([id, ...parts], ext, make),

    // Markdown files with a header, either name.md or name/index.md.
    async readDocs(folder) {
      const docs = [];
      const root = resolve(folder);
      const entries = root ? await fs.readdir(root, { withFileTypes: true }).catch((e) => {
        if (e.code !== 'ENOENT') problems.push(t.unreadable(where(`${folder}/`), e.code));
        return [];
      }) : [];
      for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (hidden(e.name)) continue;
        const isDir = e.isDirectory();
        if (!isDir && !(e.isFile() && e.name.endsWith('.md'))) continue;
        const slug = isDir ? e.name : e.name.slice(0, -3);
        const rel = path.join(folder, isDir ? path.join(e.name, 'index.md') : e.name);
        const label = where(rel);
        const raw = await ctx.readText(rel);
        if (raw === null) {
          if (isDir) warnings.push(t.noIndex(label));
          continue;
        }
        const m = raw.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
        if (!m) {
          problems.push(t.frontMatter(label));
          continue;
        }
        if (m[1].length > HEADER_LIMITS.size) {
          problems.push(t.headerSize(label));
          continue;
        }
        const meta = parseYaml(m[1], label, 1, { maxAliasCount: HEADER_LIMITS.aliases });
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
        if (!SLUG.test(slug)) problems.push(t.slug(label, slug));
        else if (docs.some((d) => d.slug === slug)) problems.push(t.duplicate(label, slug));
        else {
          if (!isText(meta.title)) problems.push(t.required(label, 'title'));
          docs.push({ slug, label, meta, folder: isDir ? path.join(folder, e.name) : null, body: raw.slice(m[0].length), title: String(meta.title ?? '') });
        }
      }
      return docs;
    },
    checkDocs: { required: t.required, date: t.date, unknownKey: t.unknownKey, list: t.list, problems, warnings },

    // Key from the environment (.env). The build stops if its value appears anywhere on the website.
    secret(name) {
      if (!module.secrets?.includes(name)) throw new Error(`"${name}" is not listed under "secrets" in module.mjs`);
      const value = process.env[name]?.trim();
      if (!value) return null;
      secrets.set(name, value);
      return value;
    },
    // Fetches from an API while building. If that fails, the last good answer is used, or null without one.
    async fetch(url, { headers = {}, minutes = 30, as = 'json', timeout = 10_000 } = {}) {
      const key = ['fetch', id, url, as];
      const old = await cache.get(key);
      if (old && Date.now() - old.time < minutes * 60_000) return old.body;
      try {
        const r = await fetch(url, { headers: { 'User-Agent': 'desktop.pink', ...headers }, signal: AbortSignal.timeout(timeout) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = as === 'json' ? await r.json() : await r.text();
        await cache.set(key, { time: Date.now(), body });
        return body;
      } catch (e) {
        // Without the query, it may contain a key.
        const { origin, pathname } = new URL(url);
        warnings.push(t.fetchFailed(id, origin + pathname, e.cause?.code ?? e.message, Boolean(old)));
        return old?.body ?? null;
      }
    },
  };
  return ctx;
}

// Hosts the browser of a visitor may contact.
export function connectHosts(module, settings) {
  const list = typeof module.connect === 'function' ? module.connect(settings) : module.connect ?? [];
  for (const host of list) if (!ORIGIN.test(host)) throw new Error(`connect: "${host}" must look like https://api.example.org`);
  return list;
}
