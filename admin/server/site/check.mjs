// Checks values of site.yaml before they are saved. Limits, names and messages all come from the generator.
// check.test.mjs compares the result with a real build.
import { BACKGROUND_LIMITS, BACKGROUND_TYPES, findImage, SITE_KEYS, SITE_URL } from '../../../generator/content.mjs';
import { messages } from '../../../generator/messages.mjs';
import { isMap, isText } from '../../../generator/settings.mjs';
import { loadTheme, PRESETS } from '../../../generator/theme.mjs';

export const BLOCKLIST = '_private/blocklist.txt';
const isScalar = (v) => ['string', 'number', 'boolean'].includes(typeof v);

// The messages are made for a log. Next to a field, the name of the file only disturbs.
const short = (message) => message.replace(/^site\.yaml: /, '');

// Colors and warnings of a theme that is not saved yet. Problems have the path below "theme".
export function checkTheme(theme, lang) {
  const t = messages(lang);
  const problems = [];
  const run = (value, path) => {
    const found = { t, problems: [], warnings: [] };
    const colors = loadTheme(value, found);
    problems.push(...found.problems.map((m) => ({ path, message: short(m) })));
    return { colors, warnings: found.warnings };
  };
  if (!isMap(theme)) {
    const { colors, warnings } = run(theme, []);
    return { colors, warnings, problems };
  }
  const { preset, ...colors } = theme;
  if (preset !== undefined && !Object.hasOwn(PRESETS, preset)) {
    run({ preset }, ['preset']);
    return { colors: null, warnings: [], problems };
  }
  // One after the other, so that each message finds its field.
  const good = { ...(preset === undefined ? {} : { preset }) };
  for (const [key, value] of Object.entries(colors)) {
    const before = problems.length;
    run({ [key]: value }, [key]);
    if (problems.length === before) good[key] = value;
  }
  return { ...run(good, []), problems };
}

// keys: only these top-level keys are looked at. An old mistake somewhere else must not stop a repair here.
// icons: from readIcons(), with the state they will have.
export async function checkSite(values, { keys, icons, contentDir, blocklistExists, lang }) {
  const t = messages(lang);
  const problems = [];
  const add = (path, message) => { problems.push({ path, message: short(message) }); };
  const isSet = (key) => keys.has(key) && values[key] != null;

  // An unknown key can only be removed.
  for (const key of keys) if (!SITE_KEYS.includes(key) && Object.hasOwn(values, key)) add([key], t.unknownKey('site.yaml', key));
  if (keys.has('title') && !isText(values.title)) add(['title'], t.required('site.yaml', 'title'));
  if (keys.has('url')) {
    if (!isText(values.url)) add(['url'], t.required('site.yaml', 'url'));
    else if (!SITE_URL.test(values.url)) add(['url'], t.siteUrl);
  }
  for (const key of ['lang', 'description']) if (isSet(key) && !isScalar(values[key])) add([key], t.text(key));

  if (isSet('strings')) {
    if (!isMap(values.strings)) add(['strings'], t.mapping('strings'));
    else for (const [k, v] of Object.entries(values.strings)) if (v !== null && !isScalar(v)) add(['strings', k], t.text(k));
  }
  if (isSet('theme')) for (const p of checkTheme(values.theme, lang).problems) add(['theme', ...p.path], p.message);
  if (isSet('background')) await checkBackground(values.background);

  async function checkBackground(value) {
    const bg = typeof value === 'string' ? { type: value } : value;
    if (!isMap(bg)) return add(['background'], t.mapping('background'));
    const here = (key) => (typeof value === 'string' ? ['background'] : ['background', key]);
    for (const k of ['shooting_stars', 'tile']) if (bg[k] != null && typeof bg[k] !== 'boolean') add(here(k), t.bool(k));
    const type = bg.type ?? 'stars';
    if (!BACKGROUND_TYPES.includes(type)) return add(here('type'), t.oneOf('type', type, BACKGROUND_TYPES));
    if (type === 'stars') {
      for (const [k, { min, max }] of Object.entries(BACKGROUND_LIMITS)) {
        if (bg[k] != null && !(typeof bg[k] === 'number' && bg[k] >= min && bg[k] <= max)) add(here(k), t.number(k, min, max));
      }
    }
    if (type === 'image') {
      if (!isText(bg.image)) add(here('image'), t.required('background', 'image'));
      else if (!await findImage(contentDir, String(bg.image))) add(here('image'), t.file('background', bg.image));
    }
    return undefined;
  }

  const known = icons.map((i) => i.id);
  const checkIds = (key, allowed) => {
    if (values[key] == null) return;
    if (!Array.isArray(values[key])) return add([key], t.list(key));
    values[key].forEach((id, i, all) => {
      if (!allowed.includes(id)) add([key, i], t.oneOf(key, isMap(id) ? JSON.stringify(id) : id, allowed));
      else if (key !== 'start_windows' && all.indexOf(id) < i) add([key, i], t.duplicate(key, id));
    });
  };
  for (const key of ['desktop', 'hidden']) if (keys.has(key)) checkIds(key, known);
  if (['start_windows', 'desktop', 'hidden'].some((k) => keys.has(k))) {
    checkIds('start_windows', icons.filter((i) => i.window && i.state !== 'off').map((i) => i.id));
  }

  if (isSet('dont_click')) {
    const v = values.dont_click;
    if (Array.isArray(v)) v.forEach((x, i) => { if (!isScalar(x)) add(['dont_click', i], t.text('dont_click')); });
    else if (!isScalar(v)) add(['dont_click'], t.text('dont_click'));
  }
  // Only this one file can be edited here, see /api/blocklist.
  if (isSet('blocklist') && (values.blocklist !== BLOCKLIST || !blocklistExists)) {
    add(['blocklist'], t.blocklistUnreadable(isScalar(values.blocklist) ? values.blocklist : '?', values.blocklist === BLOCKLIST ? 'ENOENT' : BLOCKLIST));
  }
  return problems;
}
