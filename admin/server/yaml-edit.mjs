// Changes values in YAML without touching the rest of the file.
//
// toString() of "yaml" would move comments and fold long lines everywhere. So the parser only says where
// something is, and the text is changed there. The result is parsed again and must have exactly the expected values.
import { isDeepStrictEqual as same } from 'node:util';
import YAML from 'yaml';
import { HEADER_LIMITS } from '../../generator/modules.mjs';
import { ApiError } from './errors.mjs';

const MAX_DEPTH = 50;
const FORBIDDEN = ['__proto__', 'constructor', 'prototype'];
const DATE = /^\d{4}-\d{1,2}-\d{1,2}$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const invalid = (message) => new ApiError(400, 'bad_request', message);

/* ---------- Values ---------- */

// Values from a file. Repeated anchors become separate copies.
function plain(value) {
  if (Array.isArray(value)) return value.map(plain);
  if (isObject(value)) {
    const copy = {};
    for (const [k, v] of Object.entries(value)) Object.defineProperty(copy, k, { value: plain(v), writable: true, enumerable: true, configurable: true });
    return copy;
  }
  return value === undefined || value === null ? null : value === 0 ? 0 : value;
}

// Values from a request.
function clean(value, depth = 0) {
  if (depth > MAX_DEPTH) throw invalid('The value has too many levels');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toWellFormed();
  if (typeof value === 'number' && Number.isFinite(value)) return value === 0 ? 0 : value;
  if (Array.isArray(value)) return Array.from(value, (v) => clean(v ?? null, depth + 1));
  if (isObject(value)) {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    for (const [k] of entries) checkKey(k);
    return Object.fromEntries(entries.map(([k, v]) => [k, clean(v, depth + 1)]));
  }
  throw invalid('A value has a type that YAML cannot store');
}

function checkKey(key) {
  if (FORBIDDEN.includes(key) || !key.isWellFormed()) throw invalid('This name is not allowed');
}

export function applyChanges(before, changes) {
  const values = plain(before);
  if (!Array.isArray(changes)) throw invalid('"changes" must be a list');
  for (const change of changes) {
    const keys = change?.path;
    if (!Array.isArray(keys) || !keys.length || keys.length > MAX_DEPTH || keys.some((k) => typeof k !== 'string' && !Number.isInteger(k))) {
      throw invalid('A change needs a path');
    }
    keys.forEach((k) => checkKey(String(k)));
    const value = clean(change.value ?? null);
    let at = values;
    for (const [i, key] of keys.entries()) {
      const list = Array.isArray(at);
      if (list && !(/^\d+$/.test(key) && Number(key) <= at.length)) throw invalid(`"${keys.join('.')}": the list has no such entry`);
      if (i === keys.length - 1) {
        if (value !== null) at[key] = value;
        else if (list) at.splice(Number(key), 1);
        else delete at[key];
        break;
      }
      let next = Object.hasOwn(at, key) ? at[key] : null;
      if (next === null) {
        if (value === null) break; // nothing to remove
        next = at[key] = typeof keys[i + 1] === 'number' ? [] : {};
      } else if (typeof next !== 'object') throw invalid(`"${keys.slice(0, i + 1).join('.')}" has no fields`);
      at = next;
    }
  }
  return values;
}

/* ---------- Reading ---------- */

function read(text, lineOffset = 0, options = {}) {
  const fail = (line, message) => new ApiError(422, 'yaml', message, { line: line + lineOffset });
  const doc = YAML.parseDocument(text, { keepSourceTokens: true, logLevel: 'error' });
  const [error] = doc.errors;
  if (error) throw fail(error.linePos?.[0].line ?? 1, error.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, ''));
  let values;
  try {
    values = plain(doc.toJS(options));
  } catch (e) { // too many aliases
    throw fail(1, e.message);
  }
  if (values !== null && !isObject(values)) throw fail(1, 'The file must consist of "name: value" lines');
  return { doc, values: values ?? {} };
}

/* ---------- Writing values ---------- */

const quote = (s) => JSON.stringify(s)
  .replace(/[\x7f-\x9f\u2028\u2029\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

// Also quotes what only other or older parsers read as a number, a date or a boolean.
function canBePlain(s, flow, dateAllowed) {
  if (!s || s !== s.trim() || /[\0-\x1f\x7f-\x9f\u2028\u2029\ufeff]/.test(s)) return false;
  if (/^[!&*|>'"%@`#,[\]{}]|^[-?:](\s|$)|^(---|\.\.\.)|:(\s|$)|\s#/.test(s) || (flow && /[,[\]{}]/.test(s))) return false;
  if (DATE.test(s)) return dateAllowed;
  if (/^[-+.]?\d[\d_.,:]*$|^\d{4}-\d\d?-\d\d?[Tt\s]|^(y|n|yes|no|on|off|true|false|null|~|=|<<)$/i.test(s)) return false;
  try {
    return YAML.parse(s) === s;
  } catch {
    return false;
  }
}

function scalar(value, { old, flow = false, key } = {}) {
  if (typeof value !== 'string') return String(value);
  if (/[\0-\x1f\x7f-\x9f\u2028\u2029\ufeff]/.test(value) || old?.type === 'QUOTE_DOUBLE') return quote(value);
  const single = value.includes("'") ? quote(value) : `'${value}'`;
  if (old?.type === 'QUOTE_SINGLE') return single;
  const dateAllowed = key === 'date' || (old?.type === 'PLAIN' && DATE.test(old.source ?? ''));
  return canBePlain(value, flow, dateAllowed) ? value : single;
}

function flowText(value, options) {
  if (Array.isArray(value)) return `[${value.map((v) => flowText(v)).join(', ')}]`;
  if (isObject(value)) return `{${Object.entries(value).map(([k, v]) => `${scalar(k, { flow: true })}: ${flowText(v, { key: k })}`).join(', ')}}`;
  return scalar(value, { ...options, flow: true });
}

// Lines of a value. The first one belongs behind "key:" (empty for maps and lists) or behind "-".
function render(value, column, { dash = false, ...options } = {}) {
  const pad = ' '.repeat(column + 2);
  if (typeof value === 'string' && options.old?.type !== 'QUOTE_DOUBLE'
    && /^\S/.test(value) && value.includes('\n') && !/[\0-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufeff]|\n[ \t]+(\n|$)|\n\n$/.test(value)) {
    const lines = value.replace(/\n$/, '').split('\n').map((l) => l && pad + l);
    return [value.endsWith('\n') ? '|' : '|-', ...lines];
  }
  if (value === null || typeof value !== 'object') return [scalar(value, options)];
  if (!Object.keys(value).length) return [flowText(value)];
  let lines;
  if (Array.isArray(value)) {
    const short = flowText(value);
    if (short.length <= 60 && value.every((v) => v === null || typeof v !== 'object')) return [short];
    lines = value.flatMap((v) => {
      const [first, ...rest] = render(v, column + 2, { dash: true });
      return [`${pad}- ${first}`, ...rest];
    });
  } else lines = mapLines(value, Object.keys(value), column + 2);
  return dash ? [lines[0].slice(pad.length), ...lines.slice(1)] : ['', ...lines];
}

function mapLines(map, keys, column) {
  return keys.flatMap((key) => {
    const [first, ...rest] = render(map[key], column, { key });
    return [`${' '.repeat(column)}${scalar(key)}:${first && ` ${first}`}`, ...rest];
  });
}

/* ---------- Positions ---------- */

const lineStart = (text, pos) => (pos > 0 ? text.lastIndexOf('\n', pos - 1) + 1 : 0);
function lineEnd(text, pos) {
  const i = text.indexOf('\n', pos);
  if (i < 0) return text.length;
  return i > pos && text[i - 1] === '\r' ? i - 1 : i;
}
const nextLine = (text, pos) => {
  const i = text.indexOf('\n', pos);
  return i < 0 ? text.length : i + 1;
};
const beforeLine = (text, start) => (text[start - 2] === '\r' ? start - 2 : start - 1);

// Where "key:" or "-" ends, with and without an anchor or tag behind it.
function ownerOf(tokens = [], fallback = 0) {
  const ends = (types) => tokens.filter((t) => types.includes(t.type)).map((t) => t.offset + t.source.length).at(-1);
  const after = ends(['map-value-ind', 'seq-item-ind']) ?? fallback;
  return { after, props: ends(['map-value-ind', 'seq-item-ind', 'anchor', 'tag']) ?? fallback };
}
const pairOwner = (pair) => ({
  ...ownerOf(pair.srcToken?.sep, pair.key.range[1]), key: keyName(pair),
});
const itemOwners = (seq) => seq.srcToken.items
  .filter((item) => item.start.some((t) => t.type === 'seq-item-ind')).map((item) => ownerOf(item.start));

function keyName({ key }) {
  if (!YAML.isScalar(key)) throw new Error('unusual key');
  return key.value === null ? '' : String(key.value);
}

const isEmpty = (node) => !node || (YAML.isScalar(node) && node.range[0] === node.range[1]);

function endOf(text, node, owner) {
  if (isEmpty(node)) return owner.props;
  if (YAML.isCollection(node) && !node.flow) {
    if (YAML.isMap(node)) return pairEnd(text, node.items.at(-1));
    return endOf(text, node.items.at(-1), itemOwners(node).at(-1));
  }
  if (!/^BLOCK_/.test(node.type)) return node.range[1];
  const source = text.slice(node.range[0], node.range[1]);
  // With "|+" the empty lines at the end are part of the value.
  return node.range[0] + source.replace(/^[|>]\d?\+/.test(source) ? /\r?\n$/ : /[\r\n]+$/, '').length;
}

// With the comments directly below that are indented further, for example entries that are switched off.
function pairEnd(text, pair) {
  const column = pair.key.range[0] - lineStart(text, pair.key.range[0]);
  let end = endOf(text, pair.value, pairOwner(pair));
  for (;;) {
    const start = nextLine(text, end);
    const indent = /^([ \t]*)#/.exec(text.slice(start, lineEnd(text, start)))?.[1].length ?? -1;
    if (start <= end || indent <= column) return end;
    end = lineEnd(text, start);
  }
}

/* ---------- Changing the text ---------- */

// s: { text, edits: [[start, end, text]], expand }
// expand: second try for files with anchors. Aliases become normal values.
const edit = (s, start, end, text) => s.edits.push([start, end, text]);

function applyEdits({ text, edits }, from = 0, to = text.length) {
  let result = '';
  let at = from;
  for (const [start, end, insert] of edits.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (start < at || end > to) throw new Error('edits overlap');
    result += text.slice(at, start) + insert;
    at = end;
  }
  return result + text.slice(at, to);
}

// owner is null inside of [ ] and { }.
function patch(s, owner, node, old, value) {
  if (!s.expand && same(old, value)) return;
  if (YAML.isMap(node) && isObject(value) && node.items.length) (node.flow ? patchFlow : patchMap)(s, owner, node, old, value);
  else if (YAML.isSeq(node) && Array.isArray(value) && node.items.length) (node.flow ? patchFlow : patchList)(s, owner, node, old, value);
  else if (YAML.isAlias(node) || !same(old, value)) replace(s, owner, node, value);
}

function replace(s, owner, node, value) {
  const { text } = s;
  if (!owner) return edit(s, node.range[0], node.range[1], flowText(value, { old: node }));
  const [head, ...body] = render(value, owner.column, { dash: owner.dash, key: owner.key, old: YAML.isScalar(node) ? node : undefined });
  const empty = isEmpty(node);
  const from = s.expand ? owner.after : owner.props;
  const end = endOf(text, node, owner);
  const firstLine = lineEnd(text, owner.after);
  if (empty) {
    edit(s, from, owner.props, head && ` ${head}`);
  } else if (node.range[0] > firstLine) {
    edit(s, from, owner.props, head && ` ${head}`);
    edit(s, firstLine, lineEnd(text, end), '');
  } else {
    const start = head && !s.expand ? node.range[0] : from;
    const next = start === from ? head && ` ${head}` : head;
    // Comments that are aligned stay in their column.
    const gap = end <= firstLine ? /^ {2,}(?=#)/.exec(text.slice(end, firstLine))?.[0].length ?? 0 : 0;
    const space = gap === 0 ? '' : ' '.repeat(Math.max(1, gap + end - start - next.length));
    edit(s, start, end + gap, next + space);
  }
  if (body.length) {
    // Behind comments that already are where the first entry will be.
    const at = lineEnd(text, empty || (YAML.isCollection(node) && !node.items.length) ? owner.end ?? end : end);
    edit(s, at, at, `\n${body.join('\n')}`);
  }
}

function patchMap(s, owner, node, old, value) {
  const { text } = s;
  const pairs = node.items;
  const names = pairs.map(keyName);
  const start = (pair) => pair.key.range[0];
  const kept = pairs.filter((_, i) => Object.hasOwn(value, names[i]));
  const column = start(pairs[0]) - lineStart(text, start(pairs[0]));
  // The first name of a list entry is in the same line as "-".
  const compact = text.slice(lineStart(text, start(pairs[0])), start(pairs[0])).trim() !== '';
  const remove = (pair) => edit(s, beforeLine(text, lineStart(text, start(pair))), lineEnd(text, pairEnd(text, pair)), '');
  if (!kept.length) {
    const keys = Object.keys(value);
    if (!owner) return edit(s, start(pairs[0]), lineEnd(text, pairEnd(text, pairs.at(-1))), mapLines(value, keys, 0).join('\n'));
    if (keys.length || compact) return replace(s, owner, node, value);
    // Comments between the entries stay, for the day when somebody sets the values again.
    edit(s, owner.props, owner.props, ' {}');
    return pairs.forEach(remove);
  }
  const firstKept = pairs.indexOf(kept[0]);
  if (compact && firstKept > 0) edit(s, start(pairs[0]), start(kept[0]), '');
  for (const [i, pair] of pairs.entries()) {
    if (kept.includes(pair)) {
      patch(s, { ...pairOwner(pair), column, end: pairEnd(text, pair) }, pair.value, old[names[i]], value[names[i]]);
    } else if (!compact || i > firstKept) {
      // Behind the last entry something may be added, so its line break is needed there.
      if (i > firstKept) remove(pair);
      else edit(s, lineStart(text, start(pair)), nextLine(text, pairEnd(text, pair)), '');
    }
  }
  const added = Object.keys(value).filter((k) => !names.includes(k));
  if (!added.length) return;
  const at = lineEnd(text, pairEnd(text, kept.at(-1)));
  edit(s, at, at, `\n${mapLines(value, added, column).join('\n')}`);
}

// For each new entry the old one it comes from, or -1. Comments of an entry move with it.
function matchEntries(old, value) {
  const used = new Set();
  const take = (i) => {
    used.add(i);
    return i;
  };
  const result = value.map((v, j) => (j < old.length && same(old[j], v) ? take(j) : -1));
  const each = (find) => result.forEach((r, j) => {
    const i = r < 0 ? find(value[j], j) : -1;
    if (i >= 0) result[j] = take(i);
  });
  each((v) => old.findIndex((o, i) => !used.has(i) && same(o, v)));
  each((v, j) => {
    let best = -1;
    let most = 0;
    if (isObject(v)) old.forEach((o, i) => {
      if (used.has(i) || !isObject(o)) return;
      const score = Object.keys(v).filter((k) => Object.hasOwn(o, k) && same(o[k], v[k])).length;
      if (score > most) [best, most] = [i, score];
    });
    return best;
  });
  each((v, j) => (old.length === value.length && !used.has(j) && isObject(v) === isObject(old[j]) ? j : -1));
  return result;
}

function patchList(s, owner, node, old, value) {
  const { text } = s;
  if (!value.length) return replace(s, owner, node, value);
  const owners = itemOwners(node);
  const dash = (i) => owners[i].after - 1;
  const column = dash(0) - lineStart(text, dash(0));
  const from = matchEntries(old, value);
  const patchEntry = (target, i, v) => patch(target, { ...owners[i], dash: true, column }, node.items[i], old[i], v);
  if (old.length === value.length && from.every((i, j) => i === j)) return value.forEach((v, i) => patchEntry(s, i, v));

  // Each entry with the comment directly above it. "loose" is a comment with an empty line below.
  let previous = owner.after;
  const entries = owners.map((own, i) => {
    const end = lineEnd(text, endOf(text, node.items[i], own));
    const first = lineStart(text, dash(i));
    let start = dash(i);
    let loose = '';
    let gap = '';
    if (first > previous) {
      const lines = text.slice(nextLine(text, previous), first).split(/(?<=\n)/).filter(Boolean);
      let n = lines.length;
      while (n && /^\s*#/.test(lines[n - 1])) n--;
      const comments = lines.slice(n).join('');
      const above = lines.slice(0, n);
      const comment = above.findIndex((l) => l.trim());
      gap = above.slice(0, comment < 0 ? n : comment).join('');
      loose = comment < 0 ? '' : above.slice(comment).join('');
      if (comments) start = first - comments.length + comments.search(/\S/);
    }
    previous = end;
    return { start, end, gap, loose };
  });
  // A single comment above the first entry describes the list.
  if (!entries.slice(1).some((e, i) => e.start < dash(i + 1))) entries[0].start = dash(0);
  entries[0].loose = '';

  // Comments between entries survive if the entry below them is removed.
  let carried = '';
  for (const [i, e] of entries.entries()) {
    if (!from.includes(i)) carried += e.loose;
    else {
      e.loose = carried + e.loose;
      carried = '';
    }
  }
  const usual = entries.length > 1 && entries.slice(1).every((e) => e.gap) ? entries.at(-1).gap : '';
  const pad = ' '.repeat(column);
  let result = '';
  for (const [j, v] of value.entries()) {
    const i = from[j];
    const e = entries[i];
    if (j) result += `\n${e && i && from[j - 1] === i - 1 ? e.gap : usual}`;
    if (!e) {
      const [first, ...rest] = render(v, column, { dash: true });
      result += `${j ? pad : ''}- ${[first, ...rest].join('\n')}`;
      continue;
    }
    const part = { ...s, edits: [] };
    patchEntry(part, i, v);
    if (e.loose) result += j ? e.loose : e.loose.trimStart();
    result += (j || e.loose ? pad : '') + applyEdits(part, e.start, e.end);
  }
  if (carried) result += `\n${usual}${carried.trimEnd()}`;
  edit(s, entries[0].start, entries.at(-1).end, result);
}

function patchFlow(s, owner, node, old, value) {
  const { text } = s;
  const list = Array.isArray(value);
  const items = node.items;
  const keys = list ? null : Object.keys(value);
  if (!(list ? value : keys).length) return edit(s, node.range[0], node.range[1], list ? '[]' : '{}');
  const span = (item) => (YAML.isPair(item) ? [item.key.range[0], isEmpty(item.value) ? pairOwner(item).props : item.value.range[1]] : item.range);
  const names = list ? null : items.map(keyName);
  // [index of the old entry or -1, new value, key]
  const from = list
    ? matchEntries(old, value).map((i, j) => [i, value[j]])
    : [...names.flatMap((k, i) => (Object.hasOwn(value, k) ? [[i, value[k], k]] : [])), ...keys.filter((k) => !names.includes(k)).map((k) => [-1, value[k], k])];
  const entry = (target, i, v) => {
    if (list || !isEmpty(items[i].value)) return patch(target, null, list ? items[i] : items[i].value, list ? old[i] : old[names[i]], v);
    if (v === null) return;
    const { props } = pairOwner(items[i]); // {name} or {name: }
    edit(target, props, props, `${text[props - 1] === ':' ? '' : ':'} ${flowText(v)}`);
  };
  const create = (v, k) => (list ? flowText(v) : `${scalar(k, { flow: true })}: ${flowText(v, { key: k })}`);

  const [open] = span(items[0]);
  const [, close] = span(items.at(-1));
  const before = text.slice(node.range[0] + 1, open);
  const separator = before.includes('\n') ? `,${before.slice(before.lastIndexOf('\n'))}` : ', ';
  if (items.every((_, i) => from[i]?.[0] === i)) {
    for (const [i, v] of from.slice(0, items.length)) entry(s, i, v);
    const added = from.slice(items.length).map(([, v, k]) => separator + create(v, k)).join('');
    if (added) edit(s, close, close, added);
    return;
  }
  edit(s, open, close, from.map(([i, v, k]) => {
    if (i < 0) return create(v, k);
    const part = { ...s, edits: [] };
    entry(part, i, v);
    return applyEdits(part, ...span(items[i]));
  }).join(separator));
}

function patchDocument(text, doc, old, value, expand) {
  const s = { text, edits: [], expand };
  const root = doc.contents;
  if (YAML.isMap(root) && root.items.length) {
    patch(s, null, root, old, value, 0);
    return applyEdits(s);
  }
  const lines = mapLines(value, Object.keys(value), 0).join('\n');
  if (!isEmpty(root)) { // {} or null
    edit(s, root.range[0], root.range[1], lines);
    return applyEdits(s);
  }
  return `${text}${text && !text.endsWith('\n') ? '\n' : ''}${lines}\n`;
}

// Last try for unusual files: "yaml" writes the whole text. Comments stay, but not every space.
function rebuild(text, doc, old, value) {
  const copy = YAML.parseDocument(text, { logLevel: 'error' });
  for (const key of new Set([...Object.keys(old), ...Object.keys(value)])) {
    if (!Object.hasOwn(value, key)) copy.delete(key);
    else if (!same(old[key], value[key])) copy.set(key, copy.createNode(value[key]));
  }
  return copy.toString({ lineWidth: 0, flowCollectionPadding: false });
}

/* ---------- What the store uses ---------- */

const BOM = '\uFEFF';
export const usesCrlf = (text) => /\r\n/.test(text) && !/(^|[^\r])\n/.test(text);
export const toCrlf = (text) => text.replace(/\r?\n/g, '\r\n');

export function readYamlText(raw) {
  return read(raw.startsWith(BOM) ? raw.slice(1) : raw).values;
}

// Returns { text, values }. Throws instead of returning a text with other values than expected.
export function editYamlText(raw, changes, { lineOffset = 0 } = {}) {
  const bom = raw.startsWith(BOM) ? BOM : '';
  const crlf = usesCrlf(raw);
  const text = (crlf ? raw.replaceAll('\r\n', '\n') : raw).slice(bom.length);
  const { doc, values: old } = read(text, lineOffset);
  const values = applyChanges(old, changes);
  if (same(old, values)) return { text: raw, values };
  for (const attempt of [
    () => patchDocument(text, doc, old, values, false),
    () => patchDocument(text, doc, old, values, true),
    () => rebuild(text, doc, old, values),
  ]) {
    try {
      let result = attempt();
      if (!result.trim()) result = '{}\n'; // the generator takes an empty file for one that is being saved
      if (same(read(result).values, values)) return { text: bom + (crlf ? toCrlf(result) : result), values };
    } catch { /* the next attempt, or the error below */ }
  }
  throw new ApiError(422, 'yaml', 'This file is written in an unusual way and cannot be changed here', { line: 1 + lineOffset });
}

// Like readDocs() of the generator, but an empty header counts too.
const HEADER = /^---\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/;

function readHeader(text) {
  if (text.length > HEADER_LIMITS.size) throw new ApiError(422, 'yaml', 'The header is too long', { line: 1 });
  return read(text, 1, { maxAliasCount: HEADER_LIMITS.aliases }).values;
}

// { header: values or null, body }
export function readMarkdown(raw) {
  const text = raw.startsWith(BOM) ? raw.slice(1) : raw;
  const m = HEADER.exec(text);
  return m ? { header: readHeader(m[1] ?? ''), body: text.slice(m[0].length) } : { header: null, body: text };
}

// Changes the header and, if it is given, the text below. Returns { text, values }.
export function editMarkdown(raw, changes, body) {
  const bom = raw.startsWith(BOM) ? BOM : '';
  const text = raw.slice(bom.length);
  const eol = usesCrlf(text) ? '\r\n' : '\n';
  const m = HEADER.exec(text);
  if (!m && changes.length && /^---[ \t]*\r?\n/.test(text)) {
    throw new ApiError(422, 'yaml', 'The header starts with "---", but has no second "---"', { line: 1 });
  }
  const oldBody = m ? text.slice(m[0].length) : text;
  let head = m?.[0] ?? '';
  if (m) readHeader(m[1] ?? ''); // the limits
  const edited = editYamlText(m?.[1] ?? '', changes, { lineOffset: 1 });
  if (edited.text !== (m?.[1] ?? '')) {
    const inner = edited.text.replace(/\r?\n$/, '');
    const end = m ? m[0].slice(m[0].lastIndexOf('---')) : `---${eol}`;
    head = `---${eol}${eol === '\n' ? inner : toCrlf(inner)}${eol}${end}`;
  }
  let next = oldBody;
  if (body !== undefined) {
    if (typeof body !== 'string') throw invalid('The text is missing');
    const unix = (t) => t.replace(/\r\n/g, '\n');
    if (unix(body) !== unix(oldBody)) next = eol === '\n' ? body.toWellFormed() : toCrlf(body.toWellFormed());
  }
  if (head && next && !head.endsWith('\n')) head += eol;
  const result = head + next;
  if (head) {
    const check = readMarkdown(result);
    if (!same(check.header, edited.values) || check.body !== next) {
      throw new ApiError(422, 'yaml', 'This header is written in an unusual way and cannot be changed here', { line: 1 });
    }
  }
  return { text: bom + result, values: m || head ? edited.values : null };
}
