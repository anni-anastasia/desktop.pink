// Turns the settings of module.mjs and the answer of admin.mjs into PageInfo (admin/ui/types.ts).
import { isMap } from '../../../generator/settings.mjs';
import { checkPath, fold } from '../paths.mjs';

const IMAGES = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg'];
/** What may be next to config.yaml, for example pictures for content.md. */
export const ROOT_FILES = [...IMAGES, '.mp4', '.webm', '.mp3', '.ogg', '.pdf', '.txt', '.zip'];
export { IMAGES };

// The first one is used if admin.mjs does not choose.
const WIDGETS = {
  text: ['input', 'textarea', 'select', 'radio', 'file', 'color', 'link', 'date'],
  number: ['number', 'slider'], bool: ['switch'], choice: ['select', 'radio'], link: ['link', 'input'], icon: ['icon', 'input'],
  image: ['image'], date: ['date', 'input'], markdown: ['markdown', 'textarea'], list: ['list', 'tags'], map: ['input'],
};
const OPTIONS = ['label', 'help', 'placeholder', 'show', 'widget', 'options', 'step', 'unit', 'folder'];

const WORDS = {
  en: { more: 'More', settings: 'Settings', files: 'Files', documents: 'Documents', text: 'Text', title: 'Title', draft: 'Draft', draftHelp: 'Drafts are not published.' },
  de: { more: 'Weitere', settings: 'Einstellungen', files: 'Dateien', documents: 'Dokumente', text: 'Text', title: 'Titel', draft: 'Entwurf', draftHelp: 'Entwürfe werden nicht veröffentlicht.' },
};
export const words = (lang) => WORDS[lang] ?? WORDS.en;

/** A mistake in admin.mjs, with a message in both languages. */
export class ShapeError extends Error {
  constructor(en, de) {
    super(en);
    this.texts = { en, de };
  }
}
const wrong = (where, en, de) => new ShapeError(`${where}: ${en}`, `${where}: ${de}`);

/** Text or { en, de } in the language of the request. */
export const say = (v, lang) => (isMap(v) ? say(v[lang] ?? v.en ?? v.de, lang) : typeof v === 'string' && v.trim() ? v : typeof v === 'number' ? String(v) : undefined);

function text(v, where, lang) {
  const ok = (x) => x == null || typeof x === 'string' || typeof x === 'number';
  if (!ok(v) && !(isMap(v) && Object.values(v).every(ok))) throw wrong(where, 'must be a text or { en, de }', 'muss ein Text oder { en, de } sein');
  return say(v, lang);
}

/** slideshow_seconds → "Slideshow seconds" */
export function nameOf(key) {
  const s = key.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : key;
}

/** Folder or file in the folder of the icon. Never settings, hidden names or something outside. */
function place(v, where, { empty = false } = {}) {
  const rel = typeof v === 'string' ? v.replace(/\/+$/, '') : null;
  if (rel === '' && empty) return '';
  try {
    checkPath(rel);
    if (fold(rel) === 'config.yaml') throw new Error();
  } catch {
    throw wrong(where, 'must be a visible path in the folder of the icon', 'muss ein sichtbarer Pfad im Ordner des Icons sein');
  }
  return rel;
}

const list = (v, where) => {
  if (v == null) return [];
  if (!Array.isArray(v) || !v.every(isMap)) throw wrong(where, 'must be a list of { … }', 'muss eine Liste von { … } sein');
  return v;
};

/* ---------- Fields ---------- */

function widgetOf(d, type, o, where) {
  const possible = WIDGETS[type];
  const simple = type === 'list' && ['text', 'link', 'date'].includes(d.of?.type);
  if (o.widget == null) {
    if (simple && d.of.type === 'text') return 'tags';
    if (type === 'text' && o.options) return 'select';
    if (type === 'choice' && d.options?.length <= 3) return 'radio';
    return possible[0];
  }
  if (!possible.includes(o.widget) || (o.widget === 'tags' && !simple)) {
    throw wrong(where, `the widget "${o.widget}" is not possible for the type "${type}"`, `das Widget "${o.widget}" passt nicht zum Typ "${type}"`);
  }
  if (o.widget === 'slider' && (d.min == null || d.max == null)) throw wrong(where, 'a slider needs min and max in module.mjs', 'ein Slider braucht min und max in module.mjs');
  if (o.widget === 'file' && o.folder == null) throw wrong(where, 'the widget "file" needs a folder', 'das Widget "file" braucht folder');
  if (type === 'text' && ['select', 'radio'].includes(o.widget) && !o.options) throw wrong(where, 'options are missing', 'options fehlt');
  return o.widget;
}

function optionsOf(d, o, where, lang) {
  if (o.options != null && (!Array.isArray(o.options) || !o.options.every((x) => isMap(x) ? x.value != null && !isMap(x.value) : typeof x === 'string' || typeof x === 'number'))) {
    throw wrong(where, 'options must be a list of { value, label }', 'options muss eine Liste von { value, label } sein');
  }
  const named = o.options?.map((x) => (isMap(x) ? { value: String(x.value), label: text(x.label, where, lang) ?? String(x.value) } : { value: String(x), label: String(x) }));
  if (d.type !== 'choice' || !Array.isArray(d.options)) return named;
  // Only module.mjs knows what is allowed. What admin.mjs forgets must still be possible.
  const extra = named?.find((x) => !d.options.map(String).includes(x.value));
  if (extra) throw wrong(where, `"${extra.value}" is not an option in module.mjs`, `"${extra.value}" ist keine Option in module.mjs`);
  return [...named ?? [], ...d.options.map(String).filter((v) => !named?.some((x) => x.value === v)).map((value) => ({ value, label: nameOf(value) }))];
}

const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// pattern: keys from the top with "*" for entries, that is how admin.mjs names a field. path: where the form finds it.
function fieldOf(d, pattern, path, { named, lang, prefix }) {
  const d1 = isMap(d) ? d : {};
  const type = Object.hasOwn(WIDGETS, d1.type) ? d1.type : 'text';
  const key = pattern.join('.');
  const o = named.get(key) ?? {};
  const label = text(o.label, key, lang) ?? say(d1.label, lang) ?? (pattern.at(-1) === '*' ? '' : nameOf(pattern.at(-1) ?? ''));
  const number = (v) => (typeof v === 'number' ? v : undefined);
  const inner = { named, lang };
  const widget = widgetOf(d1, type, o, key);
  return drop({
    path, type, widget,
    label: prefix ? `${prefix}: ${label}` : label,
    help: text(o.help, key, lang) ?? say(d1.help, lang),
    placeholder: text(o.placeholder, key, lang),
    show: o.show === undefined ? true : Boolean(o.show),
    required: d1.required === true,
    default: d1.default ?? (type === 'bool' ? false : undefined),
    min: number(d1.min), max: number(d1.max),
    step: number(o.step) ?? (widget === 'slider' ? (d1.max - d1.min <= 5 ? 0.05 : 1) : undefined),
    unit: text(o.unit, key, lang),
    options: optionsOf(d1, o, key, lang),
    folder: o.folder == null ? undefined : place(o.folder, key),
    of: type === 'list' ? fieldOf(d1.of ?? { type: 'text' }, [...pattern, '*'], [], inner) : undefined,
    fields: type === 'map' ? Object.entries(d1.fields ?? {}).map(([k, x]) => fieldOf(x, [...pattern, k], [k], inner)) : undefined,
  });
}

function exists(fields, [key, ...rest]) {
  if (!Object.hasOwn(fields, key)) return false;
  let d = fields[key];
  while (rest[0] === '*' && d?.type === 'list') {
    d = d.of;
    rest = rest.slice(1);
  }
  return !rest.length || (d?.type === 'map' && exists(d.fields ?? {}, rest));
}

/** Sections for the settings. Without "sections" everything is in one. */
export function sectionsOf(fields, sections, lang) {
  const named = new Map(); // "background.play" -> options
  const homes = new Map(); // "background.play" -> number of the section
  const shown = list(sections, 'sections').map((s, i) => {
    const where = `sections[${i}]`;
    if (s.fields != null && !isMap(s.fields)) throw wrong(where, 'fields must be { name: { … } }', 'fields muss { name: { … } } sein');
    for (const [key, o] of Object.entries(s.fields ?? {})) {
      if (!exists(fields, key.split('.'))) throw wrong(where, `there is no setting "${key}" in module.mjs`, `es gibt keine Einstellung "${key}" in module.mjs`);
      if (!isMap(o)) throw wrong(key, 'must be { … }', 'muss { … } sein');
      const unknown = Object.keys(o).find((k) => !OPTIONS.includes(k));
      if (unknown) throw wrong(key, `unknown option "${unknown}"`, `unbekannte Option "${unknown}"`);
      if (homes.has(key)) throw wrong(where, `"${key}" is there twice`, `"${key}" gibt es doppelt`);
      named.set(key, o);
      homes.set(key, i);
    }
    return drop({ title: text(s.title, where, lang), help: text(s.help, where, lang), collapsed: s.collapsed === true || undefined, fields: [] });
  });
  const order = [...named.keys()];
  const rest = [];
  const placed = shown.map(() => []);
  const walk = (group, base, prefix) => {
    for (const [key, d] of Object.entries(group)) {
      const path = [...base, key];
      const name = path.join('.');
      const inside = order.filter((k) => k.startsWith(`${name}.`));
      const first = homes.has(name) ? name : d?.type === 'list' ? inside[0] : undefined;
      const options = { named, lang, prefix: first ? undefined : prefix };
      if (first) placed[homes.get(first)].push([order.indexOf(first), fieldOf(d, path, path, options)]);
      else if (inside.length) walk(d.fields, path, say(d.label, lang) ?? nameOf(key)); // only a part of a map was named
      else rest.push(fieldOf(d, path, path, options));
    }
  };
  walk(fields, []);
  for (const [i, s] of shown.entries()) s.fields = placed[i].sort((a, b) => a[0] - b[0]).map(([, f]) => f);
  if (rest.length) shown.push({ title: shown.length ? words(lang).more : words(lang).settings, fields: rest });
  return shown;
}

/* ---------- Files, documents and texts ---------- */

const titleOf = (folder, fallback) => (folder ? nameOf(folder.split('/').at(-1)) : fallback);

export const filesOf = (areas, lang) => list(areas, 'files').map((a, i) => {
  const where = `files[${i}]`;
  const folder = place(a.folder ?? 'files', where, { empty: true });
  let accept = a.accept ?? [];
  if (!Array.isArray(accept) || !accept.every((x) => typeof x === 'string' && /^\.[a-z\d]+$/i.test(x))) throw wrong(where, 'accept must look like [".mp3"]', 'accept muss so aussehen: [".mp3"]');
  accept = accept.map((x) => x.toLowerCase());
  // Next to config.yaml only types that cannot be mistaken for settings or texts.
  if (!folder) accept = accept.length ? accept.filter((x) => ROOT_FILES.includes(x)) : ROOT_FILES;
  return drop({
    folder, title: text(a.title, where, lang) ?? titleOf(folder, words(lang).files), help: text(a.help, where, lang), accept,
    folders: Boolean(folder) && a.folders !== false, view: a.view === 'grid' ? 'grid' : 'list',
  });
});

const usualHeader = (lang) => ({ title: { type: 'text', required: true, label: words(lang).title }, draft: { type: 'bool', label: words(lang).draft, help: words(lang).draftHelp } });

export const documentsOf = (areas, lang) => list(areas, 'documents').map((a, i) => {
  const where = `documents[${i}]`;
  const folder = place(a.folder, where);
  if (a.header != null && (!isMap(a.header) || !Object.values(a.header).every(isMap))) throw wrong(where, 'header must be { name: { type: … } }', 'header muss { name: { type: … } } sein');
  // Here everything about a field is in one place, because module.mjs knows nothing about it.
  const named = new Map();
  const header = Object.entries(a.header ?? usualHeader(lang)).map(([key, d]) => {
    if (!Object.hasOwn(WIDGETS, d.type)) throw wrong(`${where}: ${key}`, `unknown type "${d.type}"`, `unbekannter Typ "${d.type}"`);
    named.set(key, Object.fromEntries(OPTIONS.filter((k) => k in d && !(k === 'options' && d.type === 'choice')).map((k) => [k, d[k]])));
    return fieldOf(d, [key], [key], { named, lang });
  });
  return drop({ folder, title: text(a.title, where, lang) ?? titleOf(folder), help: text(a.help, where, lang), header, body: a.body !== false });
});

export const textsOf = (areas, lang) => list(areas, 'texts').map((a, i) => {
  const where = `texts[${i}]`;
  const file = place(a.file, where);
  if (!/\.(md|txt)$/i.test(file)) throw wrong(where, 'the file must end with .md or .txt', 'die Datei muss auf .md oder .txt enden');
  return drop({ file, title: text(a.title, where, lang) ?? words(lang).text, help: text(a.help, where, lang) });
});

/* ---------- Values ---------- */

/** The settings for admin.mjs: with defaults, and without values of the wrong type, so that it does not have to check them. */
export function withDefaults(fields, input) {
  return Object.fromEntries(Object.entries(fields).map(([key, d]) => [key, valueOf(d, isMap(input) ? input[key] : undefined)]));
}
function valueOf(d, v) {
  const fallback = d?.default ?? { list: [], bool: false }[d?.type] ?? null;
  switch (d?.type) {
    case 'map': return !isMap(v) && d.default != null ? d.default : withDefaults(d.fields ?? {}, v);
    case 'list': return Array.isArray(v) ? v.map((x) => valueOf(d.of, x)) : fallback;
    case 'number': return typeof v === 'number' ? v : fallback;
    case 'bool': return typeof v === 'boolean' ? v : fallback;
    default: return typeof v === 'string' || typeof v === 'number' ? String(v) : fallback;
  }
}
