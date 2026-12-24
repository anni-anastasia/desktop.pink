// The page of an icon: what module.mjs and admin.mjs say about it, in the language of the request.
// A mistake in one of them never breaks the page. Then the automatic form is used, and page.notice says why.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import { RESERVED, resolveIcon, WINDOW_LIMITS } from '../../../generator/content.mjs';
import { listModules, SLUG } from '../../../generator/modules.mjs';
import { isMap, isText } from '../../../generator/settings.mjs';
import { ApiError } from '../errors.mjs';
import { documentsOf, filesOf, nameOf, say, sectionsOf, ShapeError, textsOf, withDefaults } from './fields.mjs';
import { createRunner } from './runner.mjs';

const project = fileURLToPath(new URL('../../../modules', import.meta.url));
const MAX_FILES = 5000;

const TEXTS = {
  en: {
    missing: (name) => `There is no module "${name}". Choose another one below, or add it to the folder modules/.`,
    broken: (name, why) => `The module "${name}" cannot be loaded, so its settings cannot be shown: ${why}`,
    failed: (name, why) => `modules/${name}/admin.mjs has a mistake, so a simple form is shown: ${why}`,
    label: 'Name', labelHelp: 'Below the icon on the desktop.', icon: 'Icon',
    description: 'Description', descriptionHelp: 'For search engines and previews of links.',
    enabled: 'Active', enabledHelp: 'If this is off, the window is not on the website at all.',
    use: 'Module', useHelp: 'The program that shows this window.',
    window: 'Window', title: 'Title of the window', width: 'Width', height: 'Height', size: 'Size when it opens. On phones, windows fill the screen.',
    strings: 'Words in this window', stringsHelp: 'Replaces single words and sentences. Empty: the usual text.',
  },
  de: {
    missing: (name) => `Es gibt kein Modul „${name}“. Wähle unten ein anderes, oder lege es im Ordner modules/ ab.`,
    broken: (name, why) => `Das Modul „${name}“ lässt sich nicht laden, daher fehlen seine Einstellungen: ${why}`,
    failed: (name, why) => `modules/${name}/admin.mjs hat einen Fehler, daher siehst du ein einfaches Formular: ${why}`,
    label: 'Name', labelHelp: 'Steht unter dem Icon auf dem Desktop.', icon: 'Icon',
    description: 'Beschreibung', descriptionHelp: 'Für Suchmaschinen und die Vorschau von Links.',
    enabled: 'Aktiv', enabledHelp: 'Wenn das aus ist, gibt es das Fenster auf der Website gar nicht.',
    use: 'Modul', useHelp: 'Das Programm, das dieses Fenster anzeigt.',
    window: 'Fenster', title: 'Titel des Fensters', width: 'Breite', height: 'Höhe', size: 'Größe beim Öffnen. Auf dem Handy füllen Fenster den Bildschirm.',
    strings: 'Texte in diesem Fenster', stringsHelp: 'Ersetzt einzelne Wörter und Sätze. Leer: der übliche Text.',
  },
};

const runners = new Map(); // one for each folder with modules
const runnerOf = (modulesDir) => {
  if (!runners.has(modulesDir)) runners.set(modulesDir, createRunner({ modulesDir }));
  return runners.get(modulesDir);
};

const notFound = () => new ApiError(404, 'not_found', 'There is no such icon');
const field = (keys, type, widget, rest) => ({ path: keys, type, widget, show: true, required: false, ...rest });

/** { name, module, error }: module is null if it is missing or broken, then error is a sentence for the owner. */
export async function readModule(config, name, lang) {
  const modulesDir = config.modulesDir ?? project;
  const t = TEXTS[lang] ?? TEXTS.en;
  const available = await listModules(modulesDir);
  if (!available.includes(name)) return { name, module: null, error: t.missing(name), available };
  try {
    const { icon, window, strings, settings } = await runnerOf(modulesDir).module(name);
    return {
      name, available, error: null,
      module: { icon, window: isMap(window) ? window : {}, strings: isMap(strings) ? strings : {}, settings: isMap(settings) ? settings : {} },
    };
  } catch (e) {
    return { name, module: null, error: t.broken(name, e.message), available };
  }
}

// What is in the folder, for modules that say nothing about it.
async function findAreas(store, id, lang) {
  const entries = await store.list(id);
  const each = (make, list) => list.flatMap((area) => {
    try { return make([area], lang); } catch { return []; } // a name that is not possible here
  });
  return {
    files: each(filesOf, entries.filter((e) => e.dir).map((e) => ({ folder: e.name }))),
    documents: [],
    texts: each(textsOf, entries.filter((e) => !e.dir && /\.md$/i.test(e.name)).map((e) => ({ file: e.name, title: e.name }))),
  };
}

// For admin.mjs: all visible files below a folder of the icon, like ctx.listFiles in load(), but without absolute paths.
const lister = (store, id) => async (folder) => {
  const found = [];
  const walk = async (rel, below) => {
    for (const e of await store.list(rel)) {
      if (found.length >= MAX_FILES) return;
      if (e.dir) await walk(e.path, `${below}${e.name}/`);
      else found.push({ rel: below + e.name, size: e.size, mtime: e.mtime });
    }
  };
  await walk(folder ? `${id}/${folder.replace(/\/+$/, '')}` : id, '');
  return found;
};

async function pageOf({ store, modulesDir, id, lang, settings, strings, found }) {
  const { name, module } = found;
  const t = TEXTS[lang] ?? TEXTS.en;
  const problems = [];
  const custom = module !== null && await fs.access(path.join(modulesDir, name, 'admin.tsx')).then(() => true, () => false);
  const fields = module?.settings ?? {};
  let said = null;
  if (module) {
    try {
      said = await runnerOf(modulesDir).describe(name, { id, lang, settings: withDefaults(fields, settings), strings }, lister(store, id));
      if (said !== null && !isMap(said)) throw new ShapeError('it must return { … }', 'es muss { … } zurückgeben');
    } catch (e) {
      said = null;
      problems.push(e.texts?.[lang] ?? e.message);
    }
  }
  // Each part is checked alone, so that a mistake in one of them leaves the others as they are.
  const part = (make, instead) => {
    try {
      return make();
    } catch (e) {
      problems.push(e.texts?.[lang] ?? e.message);
      return instead();
    }
  };
  const auto = said ? null : await findAreas(store, id, lang);
  const sections = part(() => sectionsOf(fields, said?.sections, lang), () => part(() => sectionsOf(fields, null, lang), () => []));
  const page = {
    sections,
    files: auto?.files ?? part(() => filesOf(said.files, lang), () => []),
    documents: auto?.documents ?? part(() => documentsOf(said.documents, lang), () => []),
    texts: auto?.texts ?? part(() => textsOf(said.texts, lang), () => []),
    custom,
  };
  const description = say(said?.description, lang);
  if (description) page.description = description;
  const notice = found.error ?? (problems.length ? t.failed(name, problems.join(' · ')) : null);
  if (notice) page.notice = notice;
  return page;
}

// Everything of config.yaml that is the same for every module, as sections with paths from the top of the file.
function frameOf({ id, lang, siteLang, found, view }) {
  const t = TEXTS[lang] ?? TEXTS.en;
  const { name, module, available } = found;
  const texts = (l) => ({ ...module?.strings.en, ...(l === 'de' ? module?.strings.de : {}) });
  const usual = texts(siteLang);
  const label = String((id === name ? usual.label : null) ?? id);
  const main = [{
    fields: [
      ...(module ? [] : [field(['use'], 'choice', 'select', { label: t.use, help: t.useHelp, options: available.map((value) => ({ value, label: value })) })]),
      field(['label'], 'text', 'input', { label: t.label, help: t.labelHelp, placeholder: label }),
      field(['icon'], 'icon', 'icon', { label: t.icon, ...(isText(module?.icon) ? { placeholder: String(module.icon) } : {}) }),
      field(['description'], 'text', 'textarea', { label: t.description, help: t.descriptionHelp }),
      field(['enabled'], 'bool', 'switch', { label: t.enabled, help: t.enabledHelp, default: true }),
    ],
  }];
  const size = (key) => {
    const { min, max, default: usualSize } = WINDOW_LIMITS[key];
    return field(['window', key], 'number', 'number', { label: t[key], min, max, unit: 'px', default: module?.window[key] ?? usualSize });
  };
  const more = [];
  if (view) {
    more.push({
      title: t.window, help: t.size, collapsed: true,
      fields: [field(['window', 'title'], 'text', 'input', { label: t.title, ...(module?.window.title ? { placeholder: String(module.window.title) } : {}) }), size('width'), size('height')],
    });
  }
  // The label of a module is only the name of the icon, that field is above.
  const own = Object.entries(texts(lang)).filter(([key]) => key !== 'label');
  if (own.length) {
    const count = (text) => own.filter(([, v]) => v === text).length;
    more.push({
      title: t.strings, help: t.stringsHelp, collapsed: true,
      fields: own.map(([key, text]) => field(['strings', key], 'text', 'input', {
        label: count(text) > 1 ? `${text} (${nameOf(key)})` : String(text), placeholder: String(usual[key] ?? text),
      })),
    });
  }
  return { main, more, label };
}

/**
 * Everything about an icon: { id, use, version, values, page, frame, label, icon, found }.
 * "settings" are values that are not saved yet.
 */
export async function inspectIcon({ config, store }, id, { lang = 'en', settings } = {}) {
  if (typeof id !== 'string' || !SLUG.test(id) || RESERVED.includes(id)) throw notFound();
  const modulesDir = config.modulesDir ?? project;
  if (!(await store.list('')).some((e) => e.dir && e.name === id)) throw notFound();
  const file = await store.readYaml(`${id}/config.yaml`);
  // A folder without config.yaml is an icon if there is a module with this name, like in generator/content.mjs.
  if (!file && !(await listModules(modulesDir)).includes(id)) throw notFound();
  const values = file?.values ?? {};
  const use = String(values.use ?? id);
  const found = await readModule(config, use, lang);
  const site = await store.readYaml('site.yaml').catch(() => null);
  const siteLang = /^de\b/i.test(site?.values?.lang ?? 'en') ? 'de' : 'en';
  const own = Object.fromEntries(Object.entries(isMap(values.strings) ? values.strings : {}).map(([k, v]) => [k, String(v)]));
  const strings = { ...found.module?.strings.en, ...(lang === 'de' ? found.module?.strings.de : {}), ...own };
  const view = !found.module || await fs.access(path.join(modulesDir, use, 'view.tsx')).then(() => true, () => false);
  const [page, icon] = await Promise.all([
    pageOf({ store, modulesDir, id, lang, settings: settings ?? values.settings, strings, found }),
    iconOf(config, values.icon, found.module?.icon),
  ]);
  const { main, more, label } = frameOf({ id, lang, siteLang, found, view });
  return { id, use, version: file?.version ?? null, values, page, frame: { main, more }, label: isText(values.label) ? String(values.label) : label, icon, found };
}

async function iconOf({ contentDir }, ...values) {
  const address = ({ rel }) => `/api/file?path=${encodeURIComponent(rel)}`;
  for (const v of values) {
    const icon = await resolveIcon(v, contentDir, address).catch(() => null);
    if (icon) return icon;
  }
  return { text: '▣' };
}

// Returns { use, version, values, page }: "values" is config.yaml as written, "page" is PageInfo from admin/ui/types.ts.
// "values" (only "settings") replaces what is saved. 404 if there is no such icon.
export async function describeIcon(deps, id, { lang = 'en', values } = {}) {
  const { use, version, values: saved, page } = await inspectIcon(deps, id, { lang, settings: values });
  return { use, version, values: saved, page };
}

/** Folders the page of an icon gives access to: { files, documents, texts, folders: [{ folder, images }], pictures }. */
export async function areasOf(deps, id) {
  const { page } = await inspectIcon(deps, id);
  const folders = [];
  let pictures = page.texts.length > 0; // next to config.yaml
  const look = (f) => {
    if (f.folder) folders.push({ folder: f.folder, images: f.widget === 'image' });
    else if (['image', 'markdown'].includes(f.type)) pictures = true;
    if (f.of) look(f.of);
    f.fields?.forEach(look);
  };
  page.sections.flatMap((s) => s.fields).forEach(look);
  return { files: page.files, documents: page.documents, texts: page.texts, folders, pictures };
}
