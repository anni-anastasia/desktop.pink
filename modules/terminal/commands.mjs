// The commands of the shell: (args, io, session) => exit code. They can only read.
import { absolute, isDir, lookup, matcher, sorted } from './files.mjs';

export class Failure extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

const MISSING = 'No such file or directory';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const linesOf = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));
const join = (lines) => (lines.length ? `${lines.join('\n')}\n` : '');
const child = (path, name) => (path.endsWith('/') ? path + name : `${path}/${name}`);
const quoted = (name) => (/^[\p{L}\p{N}_./~@%+=:,-]+$/u.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`);

// "-la", "-n 5" and "-n5". flags: allowed letters, a ":" after a letter means that it has a value.
function options(args, flags) {
  const found = {};
  const rest = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--') { rest.push(...args.slice(i + 1)); break; }
    if (a.startsWith('--')) throw new Failure(`unrecognized option '${a}'`, 2);
    if (a === '-' || !a.startsWith('-')) { rest.push(a); continue; }
    for (let j = 1; j < a.length; j += 1) {
      const at = a[j] === ':' ? -1 : flags.indexOf(a[j]);
      if (at < 0) throw new Failure(`invalid option -- '${a[j]}'`, 2);
      if (flags[at + 1] !== ':') { found[a[j]] = true; continue; }
      const value = a.slice(j + 1) || args[i += 1];
      if (value === undefined) throw new Failure(`option requires an argument -- '${a[j]}'`, 2);
      found[a[j]] = value;
      break;
    }
  }
  return { found, rest };
}

// Text of all files, or of the command before the pipe. Calls failed() for everything that cannot be read.
function read(paths, io, s, failed) {
  if (!paths.length && io.stdin === null) throw new Failure('missing file operand');
  const texts = [];
  for (const path of paths.length ? paths : ['-']) {
    if (path === '-') { texts.push({ path, text: io.stdin ?? '' }); continue; }
    const node = lookup(s, path);
    if (!node) failed(`${path}: ${MISSING}`);
    else if (isDir(node)) failed(`${path}: Is a directory`);
    else if (node.text === undefined) failed(`${path}: binary file, try: open ${quoted(path)}`);
    else texts.push({ path, text: node.text });
  }
  return texts;
}

// For commands that turn text into other text.
const filter = (flags, change) => (args, io, s) => {
  const { found, rest } = options(args, flags);
  let code = 0;
  const texts = read(rest, io, s, (m) => { io.err(m); code = 1; });
  io.out(change(texts.map((t) => t.text), found));
  return code;
};

/* ---------- ls ---------- */

const two = (n) => String(n).padStart(2, '0');
const date = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const sizeOf = (node) => (isDir(node) ? 4096 : node.size);
const human = (n) => {
  if (n < 1024) return String(n);
  const i = Math.min(3, Math.floor(Math.log2(n) / 10));
  const value = n / 1024 ** i;
  return `${value < 10 ? (Math.ceil(value * 10) / 10).toFixed(1) : Math.ceil(value)}${' KMG'[i]}`;
};

function ls(args, io, s) {
  const { found, rest } = options(args, 'laAh1dRFrtS');
  let code = 0;
  const show = (entries, total) => {
    const list = [...entries];
    if (found.t) list.sort(([, a], [, b]) => b.mtime - a.mtime);
    else if (found.S) list.sort(([, a], [, b]) => sizeOf(b) - sizeOf(a));
    if (found.r) list.reverse();
    // For people, folders get a "/" and unusual names get quotes, like with the usual alias of ls.
    const names = list.map(([name, node]) => (io.tty ? quoted(name) : name) + ((io.tty || found.F) && isDir(node) && !name.endsWith('/') ? '/' : ''));
    if (found.l) {
      const sizes = list.map(([, node]) => (found.h ? human(sizeOf(node)) : String(sizeOf(node))));
      const width = Math.max(0, ...sizes.map((x) => x.length));
      if (total) io.out(`total ${list.length}\n`);
      io.out(join(list.map(([, node], i) => `${isDir(node) ? 'dr-xr-xr-x' : '-r--r--r--'} root root ${sizes[i].padStart(width)} ${date(node.mtime)} ${names[i]}`)));
    } else io.out(io.tty && !found['1'] ? join(names.length ? [names.join('  ')] : []) : join(names));
  };

  const files = [];
  const dirs = [];
  for (const path of rest.length ? rest : ['.']) {
    const node = lookup(s, path);
    if (!node) { io.err(`cannot access '${path}': ${MISSING}`); code = 2; }
    else (isDir(node) && !found.d ? dirs : files).push([path, node]);
  }
  if (files.length) show(files, false);
  const titles = found.R || rest.length > 1;
  let before = files.length > 0;
  const list = (path, node) => {
    if (titles) io.out(`${before ? '\n' : ''}${path}:\n`);
    before = true;
    const entries = sorted(node).filter(([name]) => found.a || found.A || !name.startsWith('.'));
    const parent = lookup(s, `${absolute(s, path)}/..`);
    show(found.a ? [['.', node], ['..', parent], ...entries] : entries, true);
    if (found.R) for (const [name, sub] of entries) if (isDir(sub)) list(child(path, name), sub);
  };
  for (const [path, node] of dirs) list(path, node);
  return code;
}

/* ---------- Searching ---------- */

function grep(args, io, s) {
  const { found, rest } = options(args, 'invcrRlEFhH');
  const [pattern, ...paths] = rest;
  if (pattern === undefined) throw new Failure('usage: grep [-invcrlF] PATTERN [FILE]...', 2);
  let test;
  try {
    test = new RegExp(found.F ? pattern.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&') : pattern, found.i ? 'iu' : 'u');
  } catch {
    throw new Failure('Invalid regular expression', 2);
  }
  const recursive = found.r || found.R;
  let failed = false;
  let hit = false;
  const fail = (m) => { io.err(m); failed = true; };
  const search = ({ path, text }, names) => {
    const label = path === '-' ? '(standard input)' : path;
    const hits = linesOf(text).map((line, i) => [line, i + 1]).filter(([line]) => test.test(line) !== Boolean(found.v));
    if (hits.length) hit = true;
    const prefix = names && !found.h ? `${label}:` : '';
    if (found.l) io.out(hits.length ? `${label}\n` : '');
    else if (found.c) io.out(`${prefix}${hits.length}\n`);
    else io.out(join(hits.map(([line, n]) => `${prefix}${found.n ? `${n}:` : ''}${line}`)));
  };
  const walk = (path, node) => {
    if (isDir(node)) for (const [name, sub] of sorted(node)) walk(child(path, name), sub);
    else if (node.text !== undefined) search({ path, text: node.text }, true);
  };
  if (recursive && (paths.length || io.stdin === null)) {
    for (const path of paths.length ? paths : ['.']) {
      const node = lookup(s, path);
      if (node) walk(path, node);
      else fail(`${path}: ${MISSING}`);
    }
  } else for (const t of read(paths, io, s, fail)) search(t, paths.length > 1 || found.H);
  return failed ? 2 : hit ? 0 : 1;
}

function find(args, io, s) {
  const first = args.findIndex((a) => a.startsWith('-'));
  const paths = first < 0 ? args : args.slice(0, first);
  const rest = first < 0 ? [] : args.slice(first);
  const tests = [];
  let depth = Infinity;
  for (let i = 0; i < rest.length; i += 1) {
    const key = rest[i];
    if (key === '-print') continue;
    if (!['-name', '-iname', '-type', '-maxdepth'].includes(key)) throw new Failure(`unknown predicate '${key}'`);
    const value = rest[i += 1];
    if (value === undefined) throw new Failure(`missing argument to '${key}'`);
    if (key === '-maxdepth') {
      if (!/^\d+$/.test(value)) throw new Failure(`Expected a positive decimal integer argument to -maxdepth, but got '${value}'`);
      depth = Number(value);
    } else if (key === '-type') {
      if (!/^[fd]$/.test(value)) throw new Failure(`Unknown argument to -type: ${value}`);
      tests.push((_, node) => isDir(node) === (value === 'd'));
    } else {
      const regex = matcher([...value].map((c) => ({ c, wild: c === '*' || c === '?' })), key === '-iname' ? 'i' : '');
      tests.push((name) => regex.test(name));
    }
  }
  let code = 0;
  const lines = [];
  const walk = (path, name, node, level) => {
    if (tests.every((t) => t(name, node))) lines.push(path);
    if (isDir(node) && level < depth) for (const [n, sub] of sorted(node)) walk(child(path, n), n, sub, level + 1);
  };
  for (const path of paths.length ? paths : ['.']) {
    const node = lookup(s, path);
    if (node) walk(path, path.replace(/(.)\/+$/, '$1').split('/').pop() || '/', node, 0);
    else { io.err(`'${path}': ${MISSING}`); code = 1; }
  }
  io.out(join(lines));
  return code;
}

function tree(args, io, s) {
  const { found, rest } = options(args, 'adL:');
  if (found.L !== undefined && !/^[1-9]\d*$/.test(found.L)) throw new Failure('Invalid level, must be greater than 0.');
  let code = 0;
  let dirs = 0;
  let files = 0;
  const lines = [];
  const walk = (node, indent, level) => {
    if (level > Number(found.L ?? Infinity)) return;
    const entries = sorted(node).filter(([name, sub]) => (found.a || !name.startsWith('.')) && (!found.d || isDir(sub)));
    entries.forEach(([name, sub], i) => {
      const last = i === entries.length - 1;
      lines.push(`${indent}${last ? '└── ' : '├── '}${name}`);
      if (isDir(sub)) {
        dirs += 1;
        walk(sub, `${indent}${last ? '    ' : '│   '}`, level + 1);
      } else files += 1;
    });
  };
  for (const path of rest.length ? rest : ['.']) {
    const node = lookup(s, path);
    lines.push(isDir(node) ? path : `${path}  [error opening dir]`);
    if (isDir(node)) walk(node, '', 1);
    else code = 2;
  }
  io.out(join([...lines, '', plural(dirs, 'directory', 'directories') + (found.d ? '' : `, ${plural(files, 'file', 'files')}`)]));
  return code;
}

/* ---------- Text ---------- */

const part = (cut) => (args, io, s) => {
  // "head -5" is the old way to write "head -n 5".
  const { found, rest } = options(args.flatMap((a) => (/^-\d+$/.test(a) ? ['-n', a.slice(1)] : [a])), 'n:');
  const value = found.n ?? '10';
  if (!/^\+?\d+$/.test(value)) throw new Failure(`invalid number of lines: '${value}'`);
  let code = 0;
  const texts = read(rest, io, s, (m) => { io.err(`cannot open ${m}`); code = 1; });
  texts.forEach(({ path, text }, i) => {
    if (rest.length > 1) io.out(`${i ? '\n' : ''}==> ${path} <==\n`);
    io.out(join(cut(linesOf(text), value)));
  });
  return code;
};

function wc(args, io, s) {
  const { found, rest } = options(args, 'lwcm');
  const all = !found.l && !found.w && !found.c && !found.m;
  let code = 0;
  const rows = read(rest, io, s, (m) => { io.err(m); code = 1; }).map(({ path, text }) => ({
    path,
    counts: [
      ...(all || found.l ? [text.split('\n').length - 1] : []),
      ...(all || found.w ? [text.split(/\s+/).filter(Boolean).length] : []),
      ...(found.m ? [[...text].length] : []),
      ...(all || found.c ? [new TextEncoder().encode(text).length] : []),
    ],
  }));
  if (rows.length > 1) rows.push({ path: 'total', counts: rows[0].counts.map((_, i) => rows.reduce((n, r) => n + r.counts[i], 0)) });
  const width = Math.max(0, ...rows.flatMap((r) => r.counts).map((n) => String(n).length));
  io.out(join(rows.map((r) => r.counts.map((n) => String(n).padStart(width)).join(' ') + (rest.length ? ` ${r.path}` : ''))));
  return code;
}

const sort = filter('rnu', (texts, { r, n, u }) => {
  const lines = texts.flatMap(linesOf);
  const number = (x) => Number.parseFloat(x) || 0;
  lines.sort((a, b) => (n ? number(a) - number(b) : 0) || a.localeCompare(b, 'en'));
  if (r) lines.reverse();
  return join(u ? [...new Set(lines)] : lines);
});

const uniq = filter('cd', (texts, { c, d }) => {
  const groups = [];
  for (const line of texts.flatMap(linesOf)) {
    if (groups.at(-1)?.line === line) groups.at(-1).n += 1;
    else groups.push({ line, n: 1 });
  }
  return join(groups.filter((g) => !d || g.n > 1).map((g) => (c ? `${String(g.n).padStart(7)} ${g.line}` : g.line)));
});

const base64 = filter('dD', (texts, { d, D }) => {
  const text = texts.join('');
  if (!d && !D) {
    const bytes = new TextEncoder().encode(text);
    let raw = '';
    for (const b of bytes) raw += String.fromCharCode(b);
    return join(btoa(raw).match(/.{1,76}/g) ?? []);
  }
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  } catch {
    throw new Failure('invalid input');
  }
});

const cat = filter('n', (texts, { n }) => {
  const text = texts.join('');
  return n ? join(linesOf(text).map((line, i) => `${String(i + 1).padStart(6)}  ${line}`)) : text;
});

/* ---------- Everything else ---------- */

function cd(args, io, s) {
  const { rest } = options(args[0] === '-' ? ['--', ...args] : args, '');
  if (rest.length > 1) throw new Failure('too many arguments');
  const target = rest[0] === '-' ? s.oldCwd : rest[0] ?? s.home;
  const node = lookup(s, target || '.');
  if (!node) throw new Failure(`${target}: ${lookup(s, target.replace(/\/+$/, '')) ? 'Not a directory' : MISSING}`);
  if (!isDir(node)) throw new Failure(`${target}: Not a directory`);
  const cwd = absolute(s, target || '.');
  s.oldCwd = s.cwd;
  s.cwd = cwd;
  if (rest[0] === '-') io.out(`${cwd}\n`);
  return 0;
}

function open(args, io, s) {
  if (!args.length) throw new Failure('missing file operand');
  let code = 0;
  for (const path of args) {
    const node = lookup(s, path);
    if (node?.url) { io.effects.open.push(node.url); continue; }
    io.err(`${path}: ${!node ? MISSING : isDir(node) ? 'Is a directory' : `text file, try: cat ${quoted(path)}`}`);
    code = 1;
  }
  return code;
}

const TYPES = {
  png: 'PNG image data', jpg: 'JPEG image data', jpeg: 'JPEG image data', gif: 'GIF image data', webp: 'WebP image data', avif: 'AVIF image data', svg: 'SVG image',
  pdf: 'PDF document', zip: 'Zip archive data', mp3: 'MP3 audio', ogg: 'Ogg data', mp4: 'MP4 video', webm: 'WebM video',
};
function file(args, io, s) {
  if (!args.length) throw new Failure('missing file operand');
  io.out(join(args.map((path) => {
    const node = lookup(s, path);
    let type = 'ASCII text';
    if (!node) type = `cannot open (${MISSING})`;
    else if (isDir(node)) type = 'directory';
    else if (node.text === undefined) type = TYPES[path.split('.').pop().toLowerCase()] ?? 'data';
    else if (!node.text) type = 'empty';
    else if (/[^\x00-\x7f]/.test(node.text)) type = 'UTF-8 Unicode text';
    return `${path}: ${type}`;
  })));
}

function which(args, io) {
  const known = args.filter((a) => Object.hasOwn(COMMANDS, a));
  io.out(join(known.map((a) => `/usr/bin/${a}`)));
  return known.length === args.length ? 0 : 1;
}

function help(_, io, s) {
  const names = Object.keys(COMMANDS).filter((n) => !WRITING.includes(n) && !SECRET.includes(n)).sort();
  const width = Math.max(...names.map((n) => n.length)) + 2;
  // Narrow enough for a phone.
  const rows = [];
  for (let i = 0; i < names.length; i += 4) rows.push(names.slice(i, i + 4).map((n) => n.padEnd(width)).join('').trimEnd());
  io.out(`${s.help ? `${s.help}\n\n` : ''}${join(rows)}`);
}

const refuse = (args, io) => {
  const target = args.filter((a) => !a.startsWith('-')).at(-1);
  throw new Failure(target === undefined ? 'missing file operand' : `cannot write '${target}': Read-only file system`);
};
const WRITING = ['touch', 'rm', 'rmdir', 'mkdir', 'mv', 'cp', 'ln', 'chmod', 'chown', 'tee', 'dd', 'nano', 'vi', 'vim', 'emacs'];
const SECRET = ['sudo', 'su']; // work, but "help" does not mention them

const uname = (args, io, s) => {
  const { found } = options(args, 'asnrm');
  const parts = { s: 'Linux', n: s.host, r: '6.6.6-pink', m: 'x86_64' };
  io.out(`${Object.keys(parts).filter((k) => found.a || found[k] || (k === 's' && !Object.keys(found).length)).map((k) => parts[k]).join(' ')}\n`);
};

export const COMMANDS = {
  ls, cd, cat, grep, find, tree, wc, sort, uniq, base64, open, file, which, help, uname,
  less: cat, more: cat, 'xdg-open': open,
  head: part((lines, n) => lines.slice(0, Number(n))),
  tail: part((lines, n) => (n.startsWith('+') ? lines.slice(Math.max(0, Number(n) - 1)) : Number(n) ? lines.slice(-Number(n)) : [])),
  rev: filter('', (texts) => join(texts.flatMap(linesOf).map((l) => [...l].reverse().join('')))),
  pwd: (_, io, s) => io.out(`${s.cwd}\n`),
  echo: (args, io) => io.out(args[0] === '-n' ? args.slice(1).join(' ') : `${args.join(' ')}\n`),
  whoami: (_, io, s) => io.out(`${s.user}\n`),
  id: (_, io, s) => io.out(`uid=1000(${s.user}) gid=1000(${s.user}) groups=1000(${s.user})\n`),
  hostname: (_, io, s) => io.out(`${s.host}\n`),
  date: (_, io) => io.out(`${new Date().toString().replace(/ \(.*\)$/, '')}\n`),
  history: (_, io, s) => io.out(join(s.history.map((line, i) => `${String(i + 1).padStart(5)}  ${line}`))),
  true: () => 0,
  false: () => 1,
  clear: (_, io) => { io.effects.clear = true; },
  exit: (_, io) => { io.effects.exit = true; },
  sudo: (args, io, s) => {
    if (!args.length) throw new Failure('a command is required');
    io.out(`${s.user} is not in the sudoers file. This incident will be reported.\n`);
    return 1;
  },
  su: () => { throw new Failure('Authentication failure'); },
  ...Object.fromEntries(WRITING.map((name) => [name, refuse])),
};
