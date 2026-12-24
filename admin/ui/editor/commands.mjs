// What the buttons of the toolbar do. Each function returns a change for CodeMirror. Plain JavaScript for the tests.
import { EditorSelection } from '@codemirror/state';

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
const LISTS = { task: /^(\s*)[-*+] \[[ xX]\] /, bullet: /^(\s*)[-*+] (?!\[[ xX]\] )/, number: /^(\s*)\d+[.)] / };
const ANY_LIST = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/;

function linesOf(state, { from, to } = state.selection.main) {
  const lines = [];
  for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
    // A selection that ends at the start of a line does not mean this line.
    if (!lines.length || line.from < to) lines.push(line);
    if (line.to >= to) return lines;
  }
}

/** Puts **, *, ~~ or ` around the selection or the word at the cursor, or takes it away. */
export function toggleMark(state, mark) {
  const char = mark[0];
  const n = mark.length;
  // *** is bold and italic at once.
  const has = (run) => (mark === '*' ? run % 2 === 1 : run >= n);
  return state.changeByRange((range) => {
    let { from, to } = range;
    if (range.empty && state.sliceDoc(from - n, from + n) !== mark + mark) ({ from, to } = state.wordAt(from) ?? range);
    while (from < to && /\s/.test(state.sliceDoc(from, from + 1))) from += 1;
    while (to > from && /\s/.test(state.sliceDoc(to - 1, to))) to -= 1;
    const text = state.sliceDoc(from, to);
    const start = text.length - text.replace(new RegExp(`^\\${char}+`), '').length;
    const end = text.length - text.replace(new RegExp(`\\${char}+$`), '').length;
    const line = state.doc.lineAt(from);
    const before = /(.)\1*$/.exec(state.sliceDoc(line.from, from))?.[0] ?? '';
    const after = /^(.)\1*/.exec(state.sliceDoc(to, state.doc.lineAt(to).to))?.[0] ?? '';
    const outside = Math.min(before[0] === char ? before.length : 0, after[0] === char ? after.length : 0);
    if (start < text.length && has(Math.min(start, end))) {
      return { changes: [{ from, to: from + n }, { from: to - n, to }], range: EditorSelection.range(from, to - 2 * n) };
    }
    if (has(outside)) return { changes: [{ from: from - n, to: from }, { from: to, to: to + n }], range: EditorSelection.range(from - n, to - n) };
    return {
      changes: [{ from, insert: mark }, { from: to, insert: mark }],
      range: range.empty ? EditorSelection.cursor(range.from + n) : EditorSelection.range(from + n, to + n),
    };
  });
}

export const headingLevel = (state) => HEADING.exec(state.doc.lineAt(state.selection.main.head).text)?.[1].length ?? 0;

/** level 0: normal text */
export function setHeading(state, level) {
  const lines = linesOf(state);
  const changes = lines.filter((l) => l.text.trim() || lines.length === 1).map((l) => ({
    from: l.from, to: l.from + (HEADING.exec(l.text)?.[0].length ?? 0), insert: level ? `${'#'.repeat(level)} ` : '',
  }));
  return moved(state, changes);
}

// The cursor stays behind a mark that is added in front of it.
function moved(state, changes) {
  const set = state.changes(changes);
  return { changes: set, selection: state.selection.map(set, 1) };
}

/** kind: 'bullet', 'number' or 'task' */
export function toggleList(state, kind) {
  const all = linesOf(state);
  const lines = all.filter((l) => l.text.trim() || all.length === 1);
  const remove = lines.length > 0 && lines.every((l) => LISTS[kind].test(l.text));
  return moved(state, lines.map((l, i) => {
    const found = ANY_LIST.exec(l.text);
    const indent = found?.[1] ?? /^\s*/.exec(l.text)[0];
    const mark = remove ? '' : { bullet: '- ', number: `${i + 1}. `, task: '- [ ] ' }[kind];
    return { from: l.from + indent.length, to: l.from + (found?.[0].length ?? indent.length), insert: mark };
  }));
}

export function toggleQuote(state) {
  const lines = linesOf(state);
  const remove = lines.every((l) => l.text.startsWith('>'));
  return moved(state, lines.map((l) => (remove ? { from: l.from, to: l.from + /^> ?/.exec(l.text)[0].length } : { from: l.from, insert: '> ' })));
}

/** Without a selection, "label" is the text of the link. What has to be typed next is selected. */
export function insertLink(state, label) {
  const { from, to } = state.selection.main;
  const chosen = state.sliceDoc(from, to);
  const isAddress = /^(https?:\/\/|mailto:)\S+$/i.test(chosen);
  const text = isAddress || !chosen ? label : chosen;
  const address = isAddress ? chosen : 'https://';
  const start = from + 1;
  const behind = start + text.length + 2;
  return {
    changes: { from, to, insert: `[${text}](${address})` },
    selection: chosen && !isAddress ? { anchor: behind, head: behind + address.length } : { anchor: start, head: start + text.length },
  };
}

/** Inserts a block with empty lines around it. "select" is the part [from, to] that is selected then. */
export function insertBlock(state, text, select = [text.length, text.length]) {
  const line = state.doc.lineAt(state.selection.main.to);
  const empty = !line.text.trim();
  const above = line.number > 1 && state.doc.line(line.number - 1).text.trim();
  const below = line.number < state.doc.lines && state.doc.line(line.number + 1).text.trim();
  const before = empty ? (above ? '\n' : '') : '\n\n';
  const from = empty ? line.from : line.to;
  const at = from + before.length;
  return { changes: { from, to: line.to, insert: `${before}${text}${below ? '\n' : ''}` }, selection: { anchor: at + select[0], head: at + select[1] } };
}

/** The selected lines become a block of code, or an empty one is inserted. */
export function insertCode(state) {
  const { main } = state.selection;
  if (main.empty) return insertBlock(state, '```\n\n```', [4, 4]);
  const lines = linesOf(state);
  const from = lines[0].from;
  const to = lines.at(-1).to;
  const text = state.sliceDoc(from, to);
  // The fence has to be longer than every one inside.
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
  return { changes: [{ from, insert: `${fence}\n` }, { from: to, insert: `\n${fence}` }], selection: { anchor: from + fence.length + 1, head: from + fence.length + 1 + text.length } };
}

/** The smallest change that turns one text into another, so that the cursor stays where it was. */
export function difference(before, after) {
  let from = 0;
  while (from < before.length && from < after.length && before[from] === after[from]) from += 1;
  let end = 0;
  while (end < before.length - from && end < after.length - from && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}

const LETTERS = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', æ: 'ae', ø: 'o', å: 'a', ł: 'l', đ: 'd' };
/** "Über uns!" → "ueber-uns" */
export const slugOf = (title) => title.normalize('NFC').toLowerCase().replace(/[äöüßæøåłđ]/g, (c) => LETTERS[c])
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '');
