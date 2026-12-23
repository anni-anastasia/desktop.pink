// The logic of forms, without drawing. Plain JavaScript, so that the tests run in every supported version of Node.js.
// Types: logic.d.mts
export const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// In YAML an empty key, a missing key and a map without content mean the same.
const isNothing = (v) => v == null || (isMap(v) && Object.values(v).every(isNothing));

export function same(a, b) {
  if (Object.is(a, b) || (isNothing(a) && isNothing(b))) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isMap(a) || !isMap(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]));
}

export const getAt = (values, path) => path.reduce((v, key) => (v == null ? undefined : v[key]), values);

// Returns a copy. undefined and null remove the key, missing maps are created.
export function setAt(values, path, value) {
  if (!path.length) return value;
  const [key, ...rest] = path;
  const copy = Array.isArray(values) ? [...values] : isMap(values) ? { ...values } : {};
  const next = rest.length ? setAt(copy[key], rest, value) : value;
  if (next != null) copy[key] = next;
  else if (Array.isArray(copy)) copy.splice(key, 1);
  else delete copy[key];
  return copy;
}

export const applyChanges = (values, changes) => changes.reduce((v, c) => setAt(v, c.path, c.value), values);

// True if single entries can be changed in place. Otherwise the list was reordered, or an entry has another shape.
function sameEntries(before, after) {
  return before.length === after.length && after.every((v, i) => {
    if (same(v, before[i])) return true;
    return isMap(v) && isMap(before[i]) && !before.some((old, j) => j !== i && same(old, v));
  });
}

/**
 * The list for PUT: [{ path, value }], value null removes the key.
 * A list is replaced completely if entries were added, removed or moved. With wholeLists always, because the
 * numbers of its entries mean nothing in a newer version of the file.
 */
export function changesBetween(before, after, { wholeLists = false } = {}, path = []) {
  if (same(before, after)) return [];
  if (isMap(before) && isMap(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .flatMap((k) => changesBetween(before[k], after[k], { wholeLists }, [...path, k]));
  }
  if (!wholeLists && Array.isArray(before) && Array.isArray(after) && sameEntries(before, after)) {
    return after.flatMap((v, i) => changesBetween(before[i], v, { wholeLists }, [...path, i]));
  }
  return [{ path, value: after ?? null }];
}

export function move(list, from, to) {
  const copy = [...list];
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}

/** Value of a new entry in a list. */
export function newEntry(of) {
  if (of.default != null) return structuredClone(of.default);
  switch (of.type) {
    case 'map': return {};
    case 'list': return [];
    case 'bool': return false;
    case 'number': return Math.max(of.min ?? -Infinity, Math.min(of.max ?? Infinity, 0));
    case 'choice': return of.options?.[0]?.value ?? '';
    default: return '';
  }
}

const NAMES = ['title', 'name', 'label', 'text', 'id'];
const short = (v) => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '';
  return s.length > 60 ? `${s.slice(0, 59)}…` : s;
};

/** What a collapsed entry is called: its name, otherwise its first text. '' if there is nothing useful. */
export function entryTitle(entry, of) {
  if (!isMap(entry)) return short(entry);
  const fields = of?.fields ?? [];
  const names = [...NAMES, ...fields.filter((f) => ['text', 'markdown', 'link', 'date', 'image'].includes(f.type)).map((f) => f.path.join('.'))];
  for (const name of names) {
    const title = short(getAt(entry, name.split('.')));
    if (title) return title;
  }
  return '';
}

/** Name of a place in the form. The server may send the number of an entry as a text. */
export const keyOf = (path) => JSON.stringify(path.map(String));

const startsWith = (path, start) => start.every((k, i) => String(path[i]) === String(k));

// The deepest visible field that contains the path, or null.
function findField(fields, path, base) {
  for (const f of fields) {
    if (!f.show || !startsWith(path, f.path)) continue;
    const here = [...base, ...f.path];
    return below(f, path.slice(f.path.length), here) ?? here;
  }
  return null;
}
function below(field, rest, here) {
  if (!rest.length) return null;
  if (field.type === 'map') return findField(field.fields ?? [], rest, here);
  if (field.type !== 'list' || field.widget === 'tags' || !field.of || !/^\d+$/.test(rest[0])) return null;
  const entry = [...here, Number(rest[0])];
  return below(field.of, rest.slice(1), entry) ?? entry;
}

/** Sorts the problems of the server: fields = { [keyOf(path)]: messages }, and "top" for those without a visible field. */
export function placeProblems(sections, problems) {
  const fields = {};
  const top = [];
  const all = sections.flatMap((s) => s.fields);
  for (const { path, message } of problems) {
    const place = path.length ? findField(all, path, []) : null;
    if (place) (fields[keyOf(place)] ??= []).push(message);
    else top.push(message);
  }
  return { fields, top };
}

/** True if there is a problem at this place or below it. */
export function hasProblem(placed, path) {
  const start = path.map(String);
  return Object.keys(placed.fields).some((k) => startsWith(JSON.parse(k), start));
}

/** The problems below a path, for a form that shows only this part: problemsBelow(problems, ['settings']). */
export const problemsBelow = (problems, start) => problems
  .filter((p) => p.path.length >= start.length && startsWith(p.path, start))
  .map((p) => ({ ...p, path: p.path.slice(start.length) }));

/** A typed number, with point or comma. '' is undefined. What is not a number stays a text, so that nothing gets lost. */
export function parseNumber(text) {
  const s = text.trim().replace(',', '.');
  if (!s) return undefined;
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : text;
}
