import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSite } from '../../generator/testing.mjs';
import { buildTree } from './files.mjs';
import { complete, newSession, run, shortPath } from './shell.mjs';

const FILES = {
  'etc/motd': 'Hi\n',
  'home/guest/a.txt': 'one\ntwo\nthree\n',
  'home/guest/b.txt': 'two\n',
  'home/guest/my file.txt': 'spaces\n',
  'home/guest/.secret/key.txt': 'c2VjcmV0IMO8\n',
  'home/guest/docs/deep/x.md': '# X\nTWO\n',
  '__proto__/x': 'proto\n',
};
const entries = [
  ...Object.entries(FILES).map(([path, text]) => ({ path, text, size: Buffer.byteLength(text), mtime: 1e12 })),
  { path: 'home/guest/cat.png', url: '/terminal/files/cat.png', size: 2048, mtime: 1e12 },
];
const start = () => newSession(buildTree(entries), { user: 'guest', host: 'box', help: 'HELP' });

// Runs lines one after the other and returns the last result.
function sh(...lines) {
  let r = { session: start() };
  for (const line of lines) r = run(r.session, line);
  return { ...r, text: r.output.map((c) => c.text).join(''), code: r.session.code, errors: r.output.some((c) => c.err) };
}
const text = (...lines) => sh(...lines).text;

test('ls hides files with a dot until -a', () => {
  assert.equal(text('ls'), "a.txt  b.txt  cat.png  docs/  'my file.txt'\n");
  assert.equal(text('ls | cat'), 'a.txt\nb.txt\ncat.png\ndocs\nmy file.txt\n');
  assert.match(text('ls -a'), /^\.\/ {2}\.\.\/ .*\.secret\//);
  assert.match(text('ls -la'), /dr-xr-xr-x root root +4096 .* \.secret\//);
  assert.match(text('ls -lh cat.png'), /2\.0K/);
  assert.equal(text('ls -d docs'), 'docs/\n');
  assert.match(text('ls -R docs'), /docs\/deep:\nx\.md/);
  assert.deepEqual([text('ls nope'), sh('ls nope').code], ["ls: cannot access 'nope': No such file or directory\n", 2]);
});

test('cd: home, parent, back, and never above the root', () => {
  assert.equal(shortPath(start()), '~');
  assert.equal(shortPath(sh('cd docs/deep').session), '~/docs/deep');
  assert.equal(text('cd ../../../../..', 'pwd'), '/\n');
  assert.equal(text('cd /etc', 'cd -'), '/home/guest\n');
  assert.equal(text('cd /etc', 'cd', 'pwd'), '/home/guest\n');
  assert.equal(text('cd a.txt'), 'cd: a.txt: Not a directory\n');
  assert.equal(text('cd a.txt/'), 'cd: a.txt/: Not a directory\n');
  assert.equal(text('cat /__proto__/x'), 'proto\n');
  assert.equal(text('cd /constructor'), 'cd: /constructor: No such file or directory\n');
});

test('nothing can be changed', () => {
  const before = start();
  for (const line of ['rm -rf /', 'touch x', 'mkdir x', 'mv a.txt x', 'echo x > a.txt', 'echo x >> new', 'echo x | tee a.txt', 'nano a.txt']) {
    const r = run(before, line);
    assert.match(r.output.map((c) => c.text).join(''), /Read-only file system/, line);
    assert.notEqual(r.session.code, 0, line);
  }
  assert.deepEqual(before.root, buildTree(entries));
  assert.match(text('sudo rm -rf /'), /not in the sudoers file/);
  assert.equal(text('./a.txt'), 'bash: ./a.txt: Permission denied\n');
});

test('quotes, variables and wildcards', () => {
  assert.equal(text(`cat "my file.txt" my\\ file.txt 'my file.txt'`), 'spaces\nspaces\nspaces\n');
  assert.equal(text(`echo $USER "$HOME" '$HOME' \${HOSTNAME}x "a  b" $nope ~ ~/x "~"`), 'guest /home/guest $HOME boxx a  b /home/guest /home/guest/x ~\n');
  assert.equal(text('echo *.txt'), 'a.txt b.txt my file.txt\n');
  assert.equal(text('echo "*.txt" ?.txt .s*/* */deep *.zip'), '*.txt a.txt b.txt .secret/key.txt docs/deep *.zip\n');
  assert.equal(text('echo a # comment'), 'a\n');
  assert.equal(text('echo "a'), "bash: unexpected EOF while looking for matching `\"'\n");
});

test('pipes, redirects and conditions', () => {
  assert.equal(text('cat a.txt | grep t | wc -l'), '2\n');
  assert.equal(text('false && echo a || echo b; echo $?'), 'b\n0\n');
  assert.equal(text('nope 2>/dev/null; echo $?'), '127\n');
  assert.equal(text('cat nope 2>&1 | grep -c such'), '1\n');
  assert.equal(text('echo a > /dev/null'), '');
  assert.equal(text('sort < b.txt'), 'two\n');
  assert.equal(text('echo a2>/dev/null'), '');
  assert.match(text('| cat'), /syntax error near unexpected token `\|'/);
  assert.match(text('cat a.txt |'), /unexpected end of file/);
  assert.match(text('echo >'), /unexpected token `newline'/);
});

test('reading and searching', () => {
  assert.equal(text('head -1 a.txt; tail -n 1 a.txt; tail -n +3 a.txt'), 'one\nthree\nthree\n');
  assert.equal(text('grep -rin two .'), './a.txt:2:two\n./b.txt:1:two\n./docs/deep/x.md:2:TWO\n');
  assert.equal(sh('grep nope a.txt').code, 1);
  assert.match(text('grep "(" a.txt'), /Invalid regular expression/);
  assert.equal(text('find / -name "*.TXT"; find . -iname "KEY*" -type f'), './.secret/key.txt\n');
  assert.equal(text('find . -maxdepth 1 -type d'), '.\n./docs\n./.secret\n');
  assert.equal(text('tree docs'), 'docs\n└── deep\n    └── x.md\n\n1 directory, 1 file\n');
  assert.equal(text('base64 -d .secret/key.txt'), 'secret ü');
  assert.equal(text('echo "ü" | base64 | base64 -d'), 'ü\n');
  assert.equal(text('wc a.txt'), ' 3  3 14 a.txt\n');
  assert.match(text('cat'), /missing file operand/);
  assert.match(text('ls -z'), /invalid option -- 'z'/);
  assert.match(text('cat cat.png'), /binary file, try: open cat\.png/);
});

test('window: open, clear, exit, help and history', () => {
  assert.deepEqual(sh('open cat.png').open, ['/terminal/files/cat.png']);
  assert.match(text('open a.txt'), /try: cat a\.txt/);
  const cleared = sh('echo a; clear; echo b');
  assert.deepEqual([cleared.clear, cleared.text], [true, 'b\n']);
  assert.equal(sh('exit; echo a').text, '');
  assert.equal(sh('exit').exit, true);
  assert.match(text('help'), /^HELP\n\nbase64 /);
  assert.doesNotMatch(text('help'), /sudo|touch/);
  assert.equal(text('pwd', 'pwd', ' ', 'history'), '    1  pwd\n    2  history\n');
  for (const line of ['constructor', 'toString', '__proto__']) assert.match(text(line), /command not found/);
});

test('Tab completes commands and paths', () => {
  const s = start();
  const done = (line) => complete(s, line).before;
  assert.equal(done('who'), 'whoami ');
  assert.equal(done('cat a'), 'cat a.txt ');
  assert.equal(done('cat m'), 'cat my\\ file.txt ');
  assert.equal(done('cat my\\ f'), 'cat my\\ file.txt ');
  assert.equal(done('cat "my f'), 'cat "my file.txt" ');
  assert.equal(done('cd ~/d'), 'cd ~/docs/');
  assert.equal(done('ls | gr'), 'ls | grep ');
  assert.equal(done('cat .s'), 'cat .secret/');
  assert.equal(done('cat nope'), 'cat nope');
  // Hidden files are not given away.
  assert.deepEqual(complete(s, 'cat '), { before: 'cat ', options: ['a.txt', 'b.txt', 'cat.png', 'docs/', 'my file.txt'] });
});

test('build: dot_ becomes a dot, private files stay private', async () => {
  const s = await buildSite({
    'terminal/config.yaml': 'label: Terminal\n',
    'terminal/filesystem/home/guest/dot_hidden/dot_key': 'hush\r\n',
    'terminal/filesystem/home/guest/dot_pic.png': 'x',
    'terminal/filesystem/home/guest/.env': 'PRIVATE',
    'terminal/filesystem/_private/x.txt': 'PRIVATE',
    'terminal/filesystem/program': Buffer.from([1, 0, 255]),
    'terminal/filesystem/big.log': 'x'.repeat(300 * 1024),
  });
  assert.deepEqual(s.app('terminal').data, { url: '/terminal/filesystem.json' });
  const json = await s.read('terminal/filesystem.json');
  assert.deepEqual(JSON.parse(json).map(({ mtime, ...e }) => e), [
    { path: 'home/guest/.hidden/.key', size: 6, text: 'hush\n' },
    { path: 'home/guest/.pic.png', size: 1, url: '/terminal/files/home/guest/dot_pic.png' },
  ]);
  assert.equal(await s.read('terminal/files/home/guest/dot_pic.png'), 'x');
  // Neither the pages nor the sitemap give the files away.
  for (const f of ['index.html', 'terminal/index.html', 'sitemap.xml']) assert.doesNotMatch(await s.read(f), /hush|dot_|\.key/, f);
  assert.match(s.warnings.join('\n'), /filesystem\/big\.log: skipped, texts can have up to 256 KB/);
  assert.match(s.warnings.join('\n'), /filesystem\/program: skipped/);
  assert.equal(s.warnings.length, 2);
});

test('build: wrong names are reported', async () => {
  await assert.rejects(buildSite({ 'terminal/config.yaml': 'settings: { user: "../x", host: "a b" }\n' }), /"\.\.\/x" is not a user name[^]*"a b" is not a computer name/);
  const s = await buildSite({ 'terminal/config.yaml': 'settings: { user: anna }\n', 'terminal/filesystem/a.txt': 'a' });
  assert.match(s.warnings.join('\n'), /home\/anna has no files/);
});
