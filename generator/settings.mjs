// Checks the "settings" of a config.yaml against the description in module.mjs.
//
// { type: 'text' }                               text, numbers are accepted too
// { type: 'number', min, max }
// { type: 'bool' }
// { type: 'choice', options: ['a', 'b'] }
// { type: 'link' }                               https:, mailto: … or a path of this website
// { type: 'icon' }                               character, brand name or image from configs/icons
// { type: 'image' }                              image in the folder of the config, becomes its address
// { type: 'date' }                               2026-12-31
// { type: 'markdown' }                           text, becomes clean HTML. Images are in the folder of the config
// { type: 'list', of: <description> }
// { type: 'map', fields: { name: <description> } }
//
// Every description can have "default", "required: true" and "private: true" (never sent to the browser),
// and for the admin panel "label" and "help" (text or { en, de }). The website does not use these two.

export const isText = (v) => (typeof v === 'string' && v.trim() !== '') || typeof v === 'number';
export const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

// Returns the address if it is safe to link to, otherwise null.
export function safeUrl(value, base = '') {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (/^\/(?!\/)/.test(v)) return base + v;
  try {
    return ['https:', 'http:', 'mailto:', 'tel:', 'matrix:', 'xmpp:'].includes(new URL(v).protocol) ? v : null;
  } catch {
    return null;
  }
}

const fallbackOf = (d) => d.default ?? { list: [], map: undefined, bool: false }[d.type] ?? null;

// tools: { t, problems, warnings, base, icon(value, label), image(value), markdown(text) }
export async function readSettings(fields, input, label, tools) {
  const { t, problems, warnings } = tools;
  if (input != null && !isMap(input)) {
    problems.push(t.mapping(label));
    input = null;
  }
  const values = input ?? {};
  for (const k of Object.keys(values)) if (!Object.hasOwn(fields, k)) warnings.push(t.unknownKey(label, k));
  const result = {};
  for (const [key, d] of Object.entries(fields)) {
    const value = values[key];
    if (value == null) {
      if (d.required) problems.push(t.required(label, key));
      result[key] = d.type === 'map' && d.default === undefined
        ? (d.required ? null : await readSettings(d.fields, {}, `${label}: ${key}`, tools))
        : d.type === 'markdown' && d.default != null ? tools.markdown(String(d.default)) : fallbackOf(d);
    } else result[key] = await readValue(d, value, `${label}: ${key}`, tools);
  }
  return result;
}

async function readValue(d, value, label, tools) {
  const { t, problems, warnings, base } = tools;
  const fail = (message) => {
    problems.push(message);
    return fallbackOf(d);
  };
  switch (d.type) {
    case 'text':
      return typeof value === 'string' || typeof value === 'number' ? String(value) : fail(t.text(label));
    case 'markdown':
      return typeof value === 'string' || typeof value === 'number' ? tools.markdown(String(value)) ?? fail(t.markdown(label)) : fail(t.text(label));
    case 'number': {
      const { min = -Infinity, max = Infinity } = d;
      return typeof value === 'number' && value >= min && value <= max ? value : fail(t.number(label, min, max));
    }
    case 'bool':
      return typeof value === 'boolean' ? value : fail(t.bool(label));
    case 'choice':
      return d.options.includes(value) ? value : fail(t.oneOf(label, value, d.options));
    case 'link':
      return safeUrl(value, base) ?? fail(t.link(label));
    case 'date':
      return validDate(String(value)) ? String(value) : fail(t.date(label));
    case 'icon':
      return tools.icon(value, label);
    case 'image': {
      const src = isText(value) ? await tools.image(String(value)) : null;
      return src ?? fail(t.file(label, value));
    }
    case 'list': {
      if (!Array.isArray(value)) return fail(t.list(label));
      const result = [];
      for (const [i, v] of value.entries()) {
        const name = isMap(v) && isText(v.name) ? v.name : `#${i + 1}`;
        if (d.of.type === 'map' && !isMap(v)) problems.push(t.mapping(`${label}: ${name}`));
        else result.push(await readValue(d.of, v, `${label}: ${name}`, tools));
      }
      return result;
    }
    case 'map':
      return readSettings(d.fields, value, label, tools);
    default:
      warnings.push(`${label}: unknown type "${d.type}" in module.mjs`);
      return value;
  }
}

// Removes everything that is marked as private before it goes to the browser.
export function publicSettings(fields, values) {
  const clean = (d, v) => {
    if (v == null) return v;
    if (d.type === 'map') return publicSettings(d.fields, v);
    if (d.type === 'list') return v.map((x) => clean(d.of, x));
    return v;
  };
  return Object.fromEntries(Object.entries(fields).filter(([, d]) => !d.private).map(([k, d]) => [k, clean(d, values[k])]));
}
