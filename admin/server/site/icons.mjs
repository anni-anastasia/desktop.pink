// The icons of the desktop: which ones exist, how they look, and what a new one needs.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { RESERVED, resolveIcon } from '../../../generator/content.mjs';
import { messages } from '../../../generator/messages.mjs';
import { hidden, importModule, listModules, SLUG } from '../../../generator/modules.mjs';
import { isText } from '../../../generator/settings.mjs';
import { ApiError } from '../errors.mjs';

const DEFAULT_ICON = { text: '▣' };
const german = (lang) => /^de\b/i.test(String(lang ?? ''));
const textsOf = (module, lang) => ({ ...module.strings?.en, ...(german(lang) ? module.strings?.de : {}) });

export const iconOf = (value, contentDir) => resolveIcon(value, contentDir, ({ rel }) => `/api/file?path=${encodeURIComponent(rel)}`);

/* ---------- Icons ---------- */

// A list of site.yaml, whatever is written there.
export const idsOf = (value) => (Array.isArray(value) ? value : []);

// Folders that the generator takes for an icon.
async function findIds(store, available) {
  const folders = (await store.list('')).filter((e) => e.dir && e.name !== 'icons');
  const found = await Promise.all(folders.map(async ({ name }) => available.includes(name) || (await store.list(name)).some((e) => e.name === 'config.yaml')));
  return folders.filter((_, i) => found[i]).map((e) => e.name).sort();
}

async function readIcon({ config: { contentDir, modulesDir }, store }, id, available, { lang, siteLang }) {
  const t = messages(lang);
  const file = `${id}/config.yaml`;
  const icon = { id, use: id, label: id, icon: DEFAULT_ICON, window: false, enabled: true };
  const problems = [];
  if (!SLUG.test(id)) problems.push(t.slug(id, id));
  else if (RESERVED.includes(id)) problems.push(t.reserved(id, id));

  let values = {};
  let readable = true;
  try {
    const text = await store.readText(file);
    if (text && !text.text.trim()) problems.push(t.empty(file));
    else values = (await store.readYaml(file))?.values ?? {};
  } catch (e) {
    readable = false; // more messages would only distract
    problems.push(e.code === 'yaml' && e.details?.line ? t.yaml(file, e.details.line, e.message) : `${file}: ${e instanceof ApiError ? e.message : 'cannot be read'}`);
  }
  if (typeof values.enabled === 'boolean') icon.enabled = values.enabled;
  else if (values.enabled != null) problems.push(t.bool(`${file}: enabled`));
  if (isText(values.use)) icon.use = String(values.use);
  if (isText(values.label)) icon.label = String(values.label);

  let shown = null;
  if (!available.includes(values.use ?? id)) {
    if (readable) problems.push(t.noModule(file, icon.use, available));
  } else {
    icon.window = await hasWindow(modulesDir, icon.use);
    try {
      const module = await importModule(modulesDir, icon.use);
      if (!isText(values.label) && id === icon.use) icon.label = String(values.strings?.label ?? textsOf(module, siteLang).label ?? id);
      shown = await iconOf(module.icon, contentDir);
    } catch {
      problems.push(t.moduleFailed(id, icon.use, 'module.mjs'));
    }
  }
  const own = await iconOf(values.icon, contentDir);
  if (!own && isText(values.icon)) problems.push(t.icon(file, String(values.icon).trim()));
  icon.icon = own ?? shown ?? DEFAULT_ICON;
  return { ...icon, ...(problems.length ? { problem: problems.join('\n') } : {}) };
}

// Modules without a window only open another website, see MODULES.md.
const hasWindow = (modulesDir, name) => fs.access(path.join(modulesDir, name, 'view.tsx')).then(() => true, () => false);

// site: values of site.yaml. All icons in the order of the desktop, the ones that are switched off last.
export async function readIcons(deps, site, lang) {
  const available = await listModules(deps.config.modulesDir);
  const ids = await findIds(deps.store, available);
  const hiddenIds = idsOf(site.hidden);
  const wanted = [...new Set([...(site.desktop == null ? ids : idsOf(site.desktop)), ...hiddenIds])];
  const icons = await Promise.all(ids.map((id) => readIcon(deps, id, available, { lang, siteLang: site.lang })));
  const place = ({ id, state }) => (state === 'off' ? Infinity : wanted.indexOf(id));
  return icons
    .map(({ enabled, ...icon }) => ({ ...icon, state: !enabled || !wanted.includes(icon.id) ? 'off' : hiddenIds.includes(icon.id) ? 'hidden' : 'shown' }))
    .sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
}

/* ---------- Modules ---------- */

const say = (text, lang) => (typeof text === 'string' ? text : text?.[lang] ?? text?.en);
// These can be asked for when an icon is created. Lists and images are filled in later.
const ASKED = { text: 'input', link: 'link', date: 'date', number: 'number', choice: 'select', icon: 'icon' };

const needs = (fields, lang) => Object.entries(fields ?? {}).filter(([, d]) => d.required && d.default == null && Object.hasOwn(ASKED, d.type)).map(([key, d]) => ({
  path: [key], type: d.type, widget: ASKED[d.type], label: say(d.label, lang) ?? key.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()),
  ...(d.help ? { help: say(d.help, lang) } : {}), show: true, required: true,
  ...(d.min === undefined ? {} : { min: d.min }), ...(d.max === undefined ? {} : { max: d.max }),
  ...(d.options ? { options: d.options.map((value) => ({ value, label: value })) } : {}),
}));

export async function readModules({ config: { contentDir, modulesDir } }, lang) {
  const names = await listModules(modulesDir);
  return Promise.all(names.map(async (name) => {
    try {
      const module = await importModule(modulesDir, name);
      return {
        name, label: String(textsOf(module, lang).label ?? name), icon: await iconOf(module.icon, contentDir) ?? DEFAULT_ICON,
        window: await hasWindow(modulesDir, name), needs: needs(module.settings, lang),
      };
    } catch {
      return { name, label: name, icon: DEFAULT_ICON, window: false, needs: [], problem: messages(lang).moduleFailed(name, name, 'module.mjs') };
    }
  }));
}

/* ---------- A new icon ---------- */

export const PLACEHOLDER_IMAGE = 'placeholder.svg';

// A value that is valid for a required setting. The owner replaces it on the page of the icon.
function placeholder(d) {
  switch (d.type) {
    case 'number': return Math.min(d.max ?? Infinity, Math.max(d.min ?? -Infinity, 1));
    case 'bool': return false;
    case 'choice': return d.options[0];
    case 'link': return 'https://example.org';
    case 'date': return new Date().toISOString().slice(0, 10);
    case 'icon': return '★';
    case 'image': return PLACEHOLDER_IMAGE;
    case 'list': return [];
    case 'map': return placeholders(d.fields);
    default: return 'example';
  }
}
// Everything that is required and was not given.
export function placeholders(fields, given = {}) {
  const result = {};
  for (const [key, d] of Object.entries(fields ?? {})) {
    const value = given[key];
    if (value != null && value !== '') result[key] = d.type === 'map' ? placeholders(d.fields, value) : value;
    else if (d.required) result[key] = d.default ?? placeholder(d);
    else if (d.type === 'map' && d.default === undefined) {
      const inner = placeholders(d.fields); // required fields count even if the map is missing
      if (Object.keys(inner).length) result[key] = inner;
    }
  }
  return result;
}

// Texts next to config.yaml that a module reads, for example content.md. load() is never called here, so only
// its source can say it: ctx.readText('content.md').
export async function textsNeeded(modulesDir, name) {
  const source = await fs.readFile(path.join(modulesDir, name, 'module.mjs'), 'utf8');
  return [...new Set([...source.matchAll(/\breadText\(\s*(['"`])([\w-]+\.md)\1/g)].map((m) => m[2]))].filter((f) => !hidden(f));
}

/* ---------- Brands ---------- */

const require = createRequire(import.meta.url);
let brands;
const allBrands = () => {
  brands ??= fs.readdir(path.dirname(require.resolve('simple-icons/icons/github.svg')))
    .then((files) => files.map((f) => f.slice(0, -4)).filter((n) => /^[a-z0-9]{2,}$/.test(n)));
  return brands;
};
const POPULAR = [
  'mail', 'github', 'gitlab', 'mastodon', 'bluesky', 'instagram', 'youtube', 'twitch', 'discord', 'telegram', 'signal', 'matrix',
  'whatsapp', 'reddit', 'tiktok', 'spotify', 'soundcloud', 'bandcamp', 'steam', 'paypal', 'kofi', 'patreon', 'docker', 'linux',
];

// Names of brands for a search, the best ones first. The names are written like in simple-icons.
export async function findBrands(query, contentDir, limit = 48) {
  const q = query.toLowerCase().replaceAll('+', 'plus').replaceAll('.', 'dot').replaceAll('&', 'and').replace(/[^a-z0-9]/g, '');
  const names = q ? (await allBrands()).filter((n) => n.includes(q)) : POPULAR;
  const rank = (n) => (n === q ? 0 : n.startsWith(q) ? 1 : 2);
  const sorted = q ? [...new Set([q, ...names])].sort((a, b) => rank(a) - rank(b) || a.length - b.length || (a < b ? -1 : 1)) : names;
  const found = await Promise.all(sorted.slice(0, limit + 1).map(async (name) => ({ name, icon: await iconOf(name, contentDir) })));
  return { brands: found.filter((b) => b.icon && 'path' in b.icon).slice(0, limit), more: sorted.length > limit };
}
