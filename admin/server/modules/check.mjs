// Finds the values in a config.yaml that would stop the next build, with their paths.
// The rules are those of the generator: each single value goes through its readSettings().
import path from 'node:path';
import { findImage, WINDOW_LIMITS } from '../../../generator/content.mjs';
import { messages } from '../../../generator/messages.mjs';
import { isMap, readSettings } from '../../../generator/settings.mjs';

const NAME = 'x';

/** [{ path, message }], paths start at the top of the file. found: result of readModule(). */
export async function problemsOf({ config, id, values, found, lang }) {
  const t = messages(lang);
  const problems = [];
  // The generator starts its messages with the place, here the path says it.
  const say = (at, message) => problems.push({ path: at, message: message.replace(/^: x: (#1: )?/, '').replace(/^: /, '') });
  const tools = {
    t, warnings: [], base: '', markdown: (text) => text, icon: () => null, // an unknown icon is only a warning
    image: (name) => findImage(config.contentDir, path.join(id, name)),
  };
  const ask = async (d, value, at) => {
    const heard = [];
    await readSettings({ [NAME]: d }, { [NAME]: value }, '', { ...tools, problems: heard });
    for (const m of heard) say(at, m);
  };

  async function checkMap(fields, value, at) {
    if (value != null && !isMap(value)) return say(at, t.mapping(''));
    for (const [key, d] of Object.entries(fields ?? {})) {
      const v = value?.[key];
      const here = [...at, key];
      if (v != null) await checkValue(d, v, here);
      else if (d.required) say(here, t.required('', key));
      // The generator also looks into a map that is not there.
      else if (d.type === 'map' && d.default === undefined) await checkMap(d.fields, null, here);
    }
  }
  async function checkValue(d, value, at) {
    if (d.type === 'map') return checkMap(d.fields, value, at);
    if (d.type !== 'list') return ask(d, value, at);
    if (!Array.isArray(value)) return say(at, t.list(''));
    for (const [i, v] of value.entries()) {
      if (d.of.type === 'map') await (isMap(v) ? checkMap(d.of.fields, v, [...at, i]) : say([...at, i], t.mapping('')));
      else if (v !== null && d.of.type === 'list') await checkValue(d.of, v, [...at, i]);
      else await ask({ type: 'list', of: d.of }, [v], [...at, i]);
    }
  }

  const text = { type: 'text' };
  await checkMap({
    use: text, label: text, description: text, enabled: { type: 'bool' }, icon: { type: 'icon' },
    window: { type: 'map', fields: { title: text, width: { type: 'number', ...WINDOW_LIMITS.width }, height: { type: 'number', ...WINDOW_LIMITS.height } } },
    // The generator would write [object Object] on the website.
    strings: { type: 'map', fields: Object.fromEntries(Object.keys(isMap(values.strings) ? values.strings : {}).map((k) => [k, text])) },
  }, values, []);
  if (!found.available.includes(found.name)) say(['use'], t.noModule('', found.name, found.available));
  if (found.module) {
    const before = problems.length;
    await checkMap(found.module.settings, values.settings, ['settings']);
    // In case the two ever disagree: the generator is right.
    const heard = [];
    await readSettings(found.module.settings, values.settings, 'settings', { ...tools, problems: heard });
    if (heard.length && problems.length === before) for (const m of heard) say(['settings'], m);
  }
  return problems;
}

const valueAt = (values, at) => at.reduce((v, key) => v?.[key], values);
const signature = (values, { path: at, message }) => JSON.stringify([at.map((k) => (typeof k === 'number' ? '*' : k)), message, valueAt(values, at) ?? null]);

/**
 * Problems that this change causes, and those that were there before with exactly the same value.
 * Only the first ones stop saving. Otherwise a mistake in one field, perhaps made in a text editor, would lock all others.
 */
export function splitProblems(before, oldProblems, after, problems) {
  const old = oldProblems.map((p) => signature(before, p));
  const added = [];
  const remaining = [];
  for (const p of problems) {
    const i = old.indexOf(signature(after, p)); // entries of a list may have moved
    if (i < 0) added.push(p);
    else {
      old.splice(i, 1);
      remaining.push(p);
    }
  }
  return { added, remaining };
}
