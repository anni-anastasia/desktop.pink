// A small imitation of bash on a file system that only exists in memory. No DOM access, nothing is ever executed.
import { COMMANDS, Failure } from './commands.mjs';
import { absolute, isDir, lookup, matcher } from './files.mjs';

const OPERATORS = ['2>&1', '2>>', '&>>', '&&', '||', '>>', '&>', '2>', '|', ';', '&', '>', '<'];
const CONTROL = ['&&', '||', '|', ';', '&'];
const MAX_HISTORY = 200;

/* ---------- Reading a line ---------- */

// Words consist of parts, because variables and wildcards depend on the quotes: { text, quote: '' | '"' | "'" }.
function split(line) {
  const tokens = [];
  let word = null;
  const add = (text, quote) => {
    word ??= [];
    const last = word.at(-1);
    if (last && last.quote === quote) last.text += text;
    else word.push({ text, quote });
  };
  const end = () => {
    if (word) tokens.push({ word });
    word = null;
  };
  for (let i = 0; i < line.length;) {
    const c = line[i];
    if (/\s/.test(c)) { end(); i += 1; continue; }
    if (c === '#' && !word) break;
    // "2>" is only an operator at the start of a word: "echo a2>x" writes "a2".
    const op = OPERATORS.find((o) => line.startsWith(o, i) && !(o[0] === '2' && word));
    if (op) { end(); tokens.push({ op }); i += op.length; continue; }
    if (c === '\\') {
      if (i + 1 < line.length) add(line[i + 1], "'");
      i += 2;
    } else if (c === "'") {
      const close = line.indexOf("'", i + 1);
      if (close < 0) throw new Failure("unexpected EOF while looking for matching `''", 2);
      add(line.slice(i + 1, close), "'");
      i = close + 1;
    } else if (c === '"') {
      add('', '"');
      for (i += 1; line[i] !== '"'; i += 1) {
        if (i >= line.length) throw new Failure("unexpected EOF while looking for matching `\"'", 2);
        if (line[i] === '\\' && '"\\$`'.includes(line[i + 1] ?? ' ')) add(line[i += 1], "'");
        else add(line[i], '"');
      }
      i += 1;
    } else { add(c, ''); i += 1; }
  }
  end();
  return tokens;
}

// [{ after: '&&' | '||' | ';', pipeline: [{ words, redirects: [{ op, word }] }] }]
function parse(line) {
  const jobs = [];
  let after = ';';
  let pipeline = [];
  let command = { words: [], redirects: [] };
  const unexpected = (token) => new Failure(`syntax error near unexpected token \`${token}'`, 2);
  const tokens = split(line);
  for (let i = 0; i < tokens.length; i += 1) {
    const { word, op } = tokens[i];
    if (word) command.words.push(word);
    else if (!CONTROL.includes(op)) {
      if (op === '2>&1') command.redirects.push({ op });
      else {
        i += 1;
        if (!tokens[i]?.word) throw unexpected(tokens[i]?.op ?? 'newline');
        command.redirects.push({ op, word: tokens[i].word });
      }
    } else {
      if (!command.words.length && !command.redirects.length) throw unexpected(op);
      pipeline.push(command);
      command = { words: [], redirects: [] };
      if (op === '|') continue;
      jobs.push({ after, pipeline });
      pipeline = [];
      after = op === '&' ? ';' : op;
    }
  }
  if (command.words.length || command.redirects.length) jobs.push({ after, pipeline: [...pipeline, command] });
  else if (pipeline.length || after !== ';') throw new Failure('syntax error: unexpected end of file', 2);
  return jobs;
}

/* ---------- Variables, ~ and wildcards ---------- */

const variables = (s) => ({
  HOME: s.home, USER: s.user, LOGNAME: s.user, HOSTNAME: s.host, PWD: s.cwd, OLDPWD: s.oldCwd, SHELL: '/bin/bash', PATH: '/usr/bin:/bin', TERM: 'xterm', LANG: s.lang,
});

function substitute(text, s) {
  const known = variables(s);
  return text.replace(/\$(\?|\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/g, (_, raw) => {
    if (raw === '?') return String(s.code);
    const name = raw.replace(/[{}]/g, '');
    return Object.hasOwn(known, name) ? known[name] : '';
  });
}

function expand(word, s) {
  // Every character remembers whether it is a wildcard.
  const chars = [];
  word.forEach(({ text, quote }, i) => {
    let value = quote === "'" ? text : substitute(text, s);
    if (i === 0 && !quote && /^~(\/|$)/.test(value) && (value !== '~' || word.length === 1)) value = s.home + value.slice(1);
    for (const c of value) chars.push({ c, wild: !quote && (c === '*' || c === '?') });
  });
  const plain = chars.map((x) => x.c).join('');
  // An unset variable without quotes is no argument at all.
  if (!plain && word.every((p) => !p.quote)) return [];
  if (!chars.some((x) => x.wild)) return [plain];

  const segments = [[]];
  for (const x of chars) {
    if (x.c === '/') segments.push([]);
    else segments.at(-1).push(x);
  }
  let found = [''];
  segments.forEach((segment, i) => {
    const text = segment.map((x) => x.c).join('');
    const slash = i < segments.length - 1 ? '/' : '';
    if (!segment.some((x) => x.wild)) {
      found = found.map((f) => f + text + slash);
      return;
    }
    const test = matcher(segment);
    found = found.flatMap((f) => {
      const dir = lookup(s, f || '.');
      if (!isDir(dir)) return [];
      return [...dir.children].filter(([name, node]) => test.test(name)
        // Like in bash, * does not find hidden files.
        && (text.startsWith('.') || !name.startsWith('.')) && (!slash || isDir(node))).map(([name]) => f + name + slash);
    });
  });
  found = found.filter((f) => lookup(s, f));
  return found.length ? found : [plain];
}

/* ---------- Running a line ---------- */

function execute({ words, redirects }, s, piped, last, effects) {
  let stdin = piped;
  const chunks = []; // { text, err }
  const discard = { out: false, err: false };
  let merge = false;
  const args = words.flatMap((w) => expand(w, s));
  const [name, ...rest] = args;
  const err = (text) => { if (!discard.err) chunks.push({ text: `${text}\n`, err: true }); };
  let code = 0;
  try {
    for (const { op, word } of redirects) {
      if (op === '2>&1') { merge = true; continue; }
      const targets = expand(word, s);
      if (targets.length !== 1) throw new Failure('ambiguous redirect');
      const [target] = targets;
      const path = absolute(s, target);
      if (op === '<') {
        const node = lookup(s, target);
        if (!node) throw new Failure(`${target}: No such file or directory`);
        if (isDir(node)) throw new Failure(`${target}: Is a directory`);
        if (node.text === undefined) throw new Failure(`${target}: binary file`);
        stdin = node.text;
      } else if (path !== '/dev/null') throw new Failure(`${target}: Read-only file system`);
      else {
        if (op[0] !== '2') discard.out = true;
        if (op[0] !== '>') discard.err = true;
      }
    }
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    chunks.push({ text: `bash: ${e.message}\n`, err: true });
    return { chunks, code: e.code };
  }
  if (name === undefined) return { chunks, code };

  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
  if (!command) {
    const node = name.includes('/') ? lookup(s, name) : null;
    if (!name.includes('/')) err(`bash: ${name}: command not found`);
    else err(`bash: ${name}: ${!node ? 'No such file or directory' : isDir(node) ? 'Is a directory' : 'Permission denied'}`);
    return { chunks, code: node ? 126 : 127 };
  }
  const io = {
    name, stdin, effects,
    tty: last && !discard.out, // for people, not for the next command
    out: (text) => { if (!discard.out && text) chunks.push({ text, err: false }); },
    err: (text) => err(`${name}: ${text}`),
  };
  try {
    code = command(rest, io, s) ?? 0;
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    io.err(e.message);
    code = e.code;
  }
  if (merge) for (const c of chunks) c.err = false;
  return { chunks, code };
}

/**
 * Runs a line. Returns the next session, the output as [{ text, err }] and what the window has to do.
 * The given session is not changed.
 */
export function run(session, line) {
  const s = { ...session };
  const effects = { clear: false, exit: false, open: [] };
  let output = [];
  let cleared = false;
  if (line.trim() && s.history.at(-1) !== line) s.history = [...s.history, line].slice(-MAX_HISTORY);
  try {
    for (const { after, pipeline } of parse(line)) {
      if ((after === '&&' && s.code !== 0) || (after === '||' && s.code === 0)) continue;
      let stdin = null;
      for (const [i, command] of pipeline.entries()) {
        const last = i === pipeline.length - 1;
        const { chunks, code } = execute(command, s, stdin, last, effects);
        output.push(...chunks.filter((c) => last || c.err));
        stdin = chunks.filter((c) => !c.err).map((c) => c.text).join('');
        s.code = code;
      }
      if (effects.clear) {
        output = [];
        effects.clear = false;
        cleared = true;
      }
      if (effects.exit) break;
    }
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    output.push({ text: `bash: ${e.message}\n`, err: true });
    s.code = e.code;
  }
  return { session: s, output, clear: cleared, exit: effects.exit, open: effects.open };
}

export function newSession(root, { user, host, lang = 'en', help = '', history = [] }) {
  const s = { root, user, host, lang, help, history, home: `/home/${user}`, cwd: '/', oldCwd: '/', code: 0 };
  if (isDir(lookup(s, s.home))) s.cwd = s.home;
  s.oldCwd = s.cwd;
  return s;
}

/** The folder in the prompt: ~ is the home folder. */
export const shortPath = ({ cwd, home }) => (cwd === home ? '~' : cwd.startsWith(`${home}/`) ? `~${cwd.slice(home.length)}` : cwd);

/* ---------- Tab key ---------- */

/** Completes the last word of "before" (the text left of the cursor). "options" are shown if there are several. */
export function complete(s, before) {
  let quote = '';
  let start = 0;
  let word = '';
  let first = true; // the word is a command
  let empty = true;
  for (let i = 0; i < before.length; i += 1) {
    const c = before[i];
    if (quote) {
      if (c === quote) quote = '';
      else word += c;
    } else if (c === '"' || c === "'") { quote = c; empty = false; }
    else if (c === '\\') { word += before[i += 1] ?? ''; empty = false; }
    else if (/[\s|;&<>]/.test(c)) {
      if (/[|;&]/.test(c)) first = true;
      else if (!empty || /[<>]/.test(c)) first = false;
      start = i + 1;
      word = '';
      empty = true;
    } else { word += c; empty = false; }
  }
  const slash = word.lastIndexOf('/') + 1;
  const folder = word.slice(0, slash);
  const partial = word.slice(slash);
  let found; // [name, what follows]
  if (first && !slash) found = Object.keys(COMMANDS).filter((n) => n.startsWith(partial)).map((n) => [n, ' ']);
  else {
    const dir = lookup(s, folder.replace(/^~(?=\/)/, s.home) || '.');
    found = isDir(dir)
      ? [...dir.children].filter(([n]) => n.startsWith(partial) && (partial.startsWith('.') || !n.startsWith('.'))).map(([n, node]) => [n, isDir(node) ? '/' : ' '])
      : [];
  }
  if (!found.length || (first && !word)) return { before, options: [] };
  found.sort(([a], [b]) => (a < b ? -1 : 1));
  let common = found[0][0];
  for (const [n] of found) while (!n.startsWith(common)) common = common.slice(0, -1);
  const single = found.length === 1;
  const options = single || common.length > partial.length ? [] : found.map(([n, next]) => n + next.trim());
  if (!single && common === partial) return { before, options };

  const next = single ? found[0][1] : '';
  const text = folder + common;
  const done = quote
    ? quote + text + (next === ' ' ? quote : '')
    : text.replace(/[^\p{L}\p{N}_./~@%+=:,-]/gu, '\\$&');
  return { before: before.slice(0, start) + done + next, options };
}
