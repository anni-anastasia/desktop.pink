// The order of the desktop, without drawing. Types: logic.d.mts
export const STATES = ['shown', 'hidden', 'off'];

const group = (items, state) => items.filter((i) => i.state === state);
const sorted = (items) => STATES.flatMap((s) => group(items, s));

/** Puts an icon into a group, before the entry with this index. The index counts without the icon itself. */
export function place(items, id, state, index = Infinity) {
  const icon = items.find((i) => i.id === id);
  if (!icon) return items;
  const rest = items.filter((i) => i.id !== id);
  return STATES.flatMap((s) => {
    const list = group(rest, s);
    if (s === state) list.splice(Math.min(Math.max(index, 0), list.length), 0, { ...icon, state });
    return list;
  });
}

/** One step forwards or backwards in its group. */
export function step(items, id, by) {
  const icon = items.find((i) => i.id === id);
  const list = icon ? group(items, icon.state) : [];
  const index = list.findIndex((i) => i.id === id) + by;
  return !icon || index < 0 || index >= list.length ? items : place(items, id, icon.state, index);
}

export const position = (items, id) => {
  const list = group(items, items.find((i) => i.id === id)?.state);
  return { index: list.findIndex((i) => i.id === id), count: list.length };
};

export const lists = (items) => ({ desktop: group(items, 'shown').map((i) => i.id), hidden: group(items, 'hidden').map((i) => i.id) });

// Icons that are off have no order of their own in site.yaml.
export const sameOrder = (a, b) => JSON.stringify(lists(a)) === JSON.stringify(lists(b));

/** Keeps the order that is not saved yet. fresh decides which icons exist and what they look like. */
export function merge(draft, fresh) {
  const kept = draft.flatMap((d) => { const f = fresh.find((i) => i.id === d.id); return f ? [{ ...f, state: d.state }] : []; });
  return sorted([...kept, ...fresh.filter((f) => !draft.some((d) => d.id === f.id))]);
}

/**
 * Where a dragged icon would be put. boxes: the other icons of the group in their order, { left, right, top, bottom }.
 * They are in rows, like words in a text.
 */
export function indexAt(boxes, x, y) {
  const index = boxes.findIndex((b) => y < b.top || (y <= b.bottom && x < (b.left + b.right) / 2));
  return index < 0 ? boxes.length : index;
}

/** "Über mich" → "ueber-mich" */
export const slug = (text) => text.toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 50).replace(/^-|-$/g, '');

export function freeName(name, used) {
  const taken = new Set(used.map((u) => u.toLowerCase()));
  if (!name || !taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name}-${n}`)) n += 1;
  return `${name}-${n}`;
}
