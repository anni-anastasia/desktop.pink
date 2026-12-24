// Compares two texts line by line.
const MAX = 4_000_000; // cells of the table, more would block the browser

const split = (text) => (text === '' ? [] : text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'));

/** [{ kind: 'same' | 'add' | 'remove', text }] that turns "before" into "after". */
export function compare(before, after) {
  const a = split(before);
  const b = split(after);
  const line = (kind) => (text) => ({ kind, text });
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const middle = [];
  if (x.length * y.length > MAX) middle.push(...x.map(line('remove')), ...y.map(line('add')));
  else {
    // Length of the longest common part from here to the end.
    const width = y.length + 1;
    const table = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { middle.push(line('same')(x[i])); i += 1; j += 1; }
      else if (j >= y.length || (i < x.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) middle.push(line('remove')(x[i++]));
      else middle.push(line('add')(y[j++]));
    }
  }
  return [...a.slice(0, start).map(line('same')), ...middle, ...a.slice(a.length - end).map(line('same'))];
}

/** Leaves out what is far away from every change: { kind: 'gap', count }. */
export function shorten(lines, around = 3) {
  const near = new Set();
  lines.forEach((l, i) => { if (l.kind !== 'same') for (let k = i - around; k <= i + around; k++) near.add(k); });
  const shown = [];
  lines.forEach((l, i) => {
    if (near.has(i)) shown.push(l);
    else if (shown.at(-1)?.kind === 'gap') shown.at(-1).count += 1;
    else shown.push({ kind: 'gap', count: 1 });
  });
  return shown;
}
