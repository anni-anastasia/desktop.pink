import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createStore } from './store.mjs';

const real = fileURLToPath(new URL('../test/configs/', import.meta.url));
const DAY = 86_400_000;

// A store on a copy of the real configs/.
async function setup(t, options = {}) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'admin-store-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const contentDir = path.join(root, 'configs');
  const dataDir = path.join(root, 'data');
  await fs.cp(real, contentDir, { recursive: true });
  const store = createStore({ contentDir, dataDir, maxUpload: 1000, ...options });
  await store.init();
  const file = (rel) => path.join(contentDir, rel);
  return {
    root, contentDir, dataDir, store, file,
    read: (rel) => fs.readFile(file(rel), 'utf8').catch(() => null),
    marker: () => fs.readFile(file('.changed'), 'utf8').catch(() => null),
    // Hidden files that should not be there any more.
    async leftovers() {
      const names = [...await fs.readdir(contentDir, { recursive: true }), ...await fs.readdir(dataDir, { recursive: true })];
      return names.filter((n) => path.basename(n).startsWith('.upload-'));
    },
  };
}
const stream = (...chunks) => Readable.from(chunks.map((c) => Buffer.from(c)));
const code = (status, name) => (e) => {
  assert.equal(e.status, status, e.stack);
  assert.equal(e.code, name);
  assert.ok(!e.message.includes(os.tmpdir()));
  return true;
};
// Behaves as if dataDir were on another disk.
const twoDisks = (fail = () => false) => async (from, to) => {
  if (fail(from, to)) throw Object.assign(new Error('no'), { code: 'EACCES' });
  const disk = (p) => p.includes(`${path.sep}data${path.sep}`);
  if (disk(from) !== disk(to)) throw Object.assign(new Error('other disk'), { code: 'EXDEV' });
  return fs.rename(from, to);
};

test('every method refuses dangerous paths', async (t) => {
  const { store, root, contentDir, marker } = await setup(t);
  await fs.writeFile(path.join(root, 'outside.txt'), 'secret');
  await fs.symlink(root, path.join(contentDir, 'music/files/out'));
  await fs.symlink(path.join(root, 'outside.txt'), path.join(contentDir, 'music/files/out.txt'));
  const methods = (rel) => [
    () => store.readText(rel), () => store.writeText(rel, 'x', { version: null }), () => store.readYaml(rel),
    () => store.editYaml(rel, [{ path: ['a'], value: 1 }], { version: null }), () => store.editHeader(rel, [], 'x', { version: null }),
    () => store.openRead(rel), () => store.upload(rel, stream('x'), { overwrite: true }), () => store.mkdir(rel),
    () => store.move(rel, 'music/files/new.txt'), () => store.move('music/files/README.txt', rel), () => store.remove(rel),
    ...(rel === '' || rel === undefined ? [] : [() => store.list(rel)]),
  ];
  const bad = [
    '', '/', '/etc/passwd', '..', '../outside.txt', 'music/../../outside.txt', 'music//files', 'music/', './site.yaml', 'music/./files',
    'C:/x', 'c:x', 'music\\files', '\\\\host\\x', 'a\0b', 'a\nb', '_private/x', 'music/_x', '.git/config', 'music/files/.hidden', 'x~',
    `music/files/${'x'.repeat(256)}`, `music/files/${'é'.repeat(200)}`, 'music/files/a/'.repeat(100), 'a\ud800', undefined, null, 5, {}, ['a'],
    'music/files/out/outside.txt', 'music/files/out', 'music/files/out.txt',
  ];
  for (const rel of bad) {
    for (const [i, call] of methods(rel).entries()) await assert.rejects(async () => call(), code(400, 'bad_path'), `${String(rel)} ${i}`);
  }
  assert.equal(await fs.readFile(path.join(root, 'outside.txt'), 'utf8'), 'secret');
  assert.equal(await marker(), null);
  assert.ok(!(await store.list('music/files')).some((e) => e.name.startsWith('out')));
  for (const rel of ['.hidden', 'a/.b', 'a~']) await assert.rejects(store.writeText(rel, 'x', { version: null, internal: true }), code(400, 'bad_path'));
});

test('configs/ itself may be a link', async (t) => {
  const { root, contentDir } = await setup(t);
  await fs.symlink(contentDir, path.join(root, 'link'));
  const store = createStore({ contentDir: path.join(root, 'link'), dataDir: path.join(root, 'data') });
  await store.init();
  assert.equal((await store.readYaml('site.yaml')).values.title, 'my desktop');
  await store.mkdir('music/files/a');
  await store.remove('music/files/a');
});

test('init: clear errors, removes only its own old temporary files', async (t) => {
  const { root, contentDir, dataDir, file } = await setup(t);
  await assert.rejects(createStore({ contentDir: path.join(root, 'nothing'), dataDir }).init(), /CONTENT_DIR/);
  await assert.rejects(createStore({ contentDir, dataDir: file('site.yaml') }).init(), /DATA_DIR/);
  await assert.rejects(createStore({ contentDir, dataDir: file('data') }).init(), /separate/);
  await fs.rm(file('data'), { recursive: true });
  await fs.writeFile(file('music/files/.upload-0123456789abcdef'), 'x');
  await fs.writeFile(file('music/files/.upload-mine'), 'x');
  await createStore({ contentDir, dataDir }).init();
  assert.deepEqual((await fs.readdir(file('music/files'))).sort(), ['.upload-mine', 'README.txt']);
});

test('texts: versions, conflicts, nothing to do, modes', async (t) => {
  const { store, file, read, marker, leftovers } = await setup(t);
  assert.equal(await store.readText('about/none.md'), null);
  assert.equal(await store.readText('about'), null);
  const old = await store.readText('about/content.md');
  const same = await store.writeText('about/content.md', old.text, { version: old.version });
  assert.deepEqual(same, { version: old.version, change: null });
  const a = await store.writeText('about/content.md', 'A', { version: old.version });
  assert.equal(a.change, await marker());
  assert.equal((await store.writeText('about/content.md', 'A', { version: a.version })).change, a.change);
  await assert.rejects(store.writeText('about/content.md', 'B', { version: old.version }), code(409, 'conflict'));
  await assert.rejects(store.writeText('about/content.md', 'B', { version: null }), code(409, 'conflict'));
  await assert.rejects(store.writeText('about/content.md', 'B', {}), code(400, 'bad_request'));
  await assert.rejects(store.writeText('about/new.md', 'B', { version: 'x' }), code(409, 'conflict'));
  await assert.rejects(store.writeText('about/content.md/x', 'B', { version: null }), code(409, 'exists'));
  await assert.rejects(store.writeText('about/content.md', 5, { version: a.version }), code(400, 'bad_request'));
  assert.equal(await read('about/content.md'), 'A');

  const umask = process.umask(0o077);
  t.after(() => process.umask(umask));
  await store.writeText('new/deep/x.md', 'x', { version: null });
  assert.equal((await fs.stat(file('new/deep/x.md'))).mode & 0o777, 0o644);
  assert.equal((await fs.stat(file('new/deep'))).mode & 0o777, 0o755);
  await store.writeText('_private/blocklist.txt', 'x', { version: null, internal: true });
  assert.equal((await store.readText('_private/blocklist.txt', { internal: true })).text, 'x');
  await assert.rejects(store.readText('_private/blocklist.txt'), code(400, 'bad_path'));

  await fs.writeFile(file('about/win.md'), '\ufeffa\r\nb\r\n');
  const win = await store.readText('about/win.md');
  assert.equal(win.text, 'a\r\nb\r\n');
  assert.equal((await store.writeText('about/win.md', 'a\nb\n', { version: win.version })).version, win.version);
  await fs.writeFile(file('about/latin.md'), Buffer.from([0xe9]));
  await assert.rejects(store.readText('about/latin.md'), code(422, 'encoding'));
  assert.deepEqual(await leftovers(), []);
});

test('YAML and headers', async (t) => {
  const { store, read, file } = await setup(t);
  const before = await read('site.yaml');
  const { version, values } = await store.readYaml('site.yaml');
  const r = await store.editYaml('site.yaml', [{ path: ['theme'], value: 'mint' }], { version });
  assert.equal(await read('site.yaml'), before.replace('theme: pink', 'theme: mint'));
  assert.deepEqual(r.values, { ...values, theme: 'mint' });
  assert.equal((await store.readYaml('site.yaml')).version, r.version);
  await assert.rejects(store.editYaml('site.yaml', [], { version }), code(409, 'conflict'));
  await assert.rejects(store.editYaml('site.yaml', [{ path: ['__proto__', 'x'], value: 1 }], { version: r.version }), code(400, 'bad_request'));
  assert.deepEqual(await store.editYaml('chess/config.yaml', [{ path: ['a'], value: null }], { version: null }), { version: null, values: {}, change: r.change });
  await store.editYaml('chess/config.yaml', [{ path: ['settings', 'level'], value: 3 }], { version: null });
  assert.equal(await read('chess/config.yaml'), 'settings:\n  level: 3\n');
  await fs.writeFile(file('chess/config.yaml'), 'a: 1\nb: [\n');
  await assert.rejects(store.readYaml('chess/config.yaml'), (e) => code(422, 'yaml')(e) && e.details.line >= 2);

  const post = 'blog/posts/hello-world/index.md';
  const text = await store.readText(post);
  const h = await store.editHeader(post, [{ path: ['draft'], value: true }], undefined, { version: text.version });
  assert.equal(await read(post), text.text.replace('draft: false', 'draft: true'));
  assert.equal(h.values.draft, true);
  await store.editHeader('blog/posts/b/index.md', [{ path: ['title'], value: 'B' }], 'Hi\n', { version: null });
  assert.equal(await read('blog/posts/b/index.md'), '---\ntitle: B\n---\nHi\n');
});

test('uploads: only complete files become visible', async (t) => {
  const { store, read, marker, leftovers, contentDir } = await setup(t);
  const r = await store.upload('music/files/new/a.mp3', stream('12', '345'));
  assert.deepEqual(r, { path: 'music/files/new/a.mp3', size: 5, change: await marker() });
  await assert.rejects(store.upload('music/files/new/a.mp3', stream('x')), code(409, 'exists'));
  await assert.rejects(store.upload('music/files/new', stream('x'), { overwrite: true }), code(409, 'exists'));
  await assert.rejects(store.upload('music/files/new/a.mp3/b', stream('x')), code(409, 'exists'));
  await store.upload('music/files/new/a.mp3', stream('new'), { overwrite: true });
  assert.equal(await read('music/files/new/a.mp3'), 'new');
  const [old] = await store.history({ path: 'music/files/new/a.mp3' });
  assert.equal(old.kind, 'deleted');
  await store.restore(old.id);
  assert.equal(await read('music/files/new/a.mp3'), '12345');
  assert.equal((await store.history({ path: 'music/files/new/a.mp3' })).length, 1);

  await assert.rejects(store.upload('music/files/big/b.mp3', stream('x'.repeat(600), 'x'.repeat(600))), code(413, 'too_large'));
  await assert.rejects(store.upload('music/files/big/b.mp3', stream('12345'), { limit: 4 }), code(413, 'too_large'));
  const broken = new Readable({ read() {} });
  const upload = store.upload('music/files/big/c.mp3', broken);
  broken.push('half');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(!(await store.list('music/files')).some((e) => e.name.includes('upload') || e.name === 'big'));
  assert.equal((await leftovers()).length, 1);
  broken.destroy(new Error('gone'));
  await assert.rejects(upload, code(400, 'aborted'));
  assert.deepEqual(await leftovers(), []);
  assert.ok(!(await fs.readdir(path.join(contentDir, 'music/files'))).includes('big'));

  // The folder disappears while the file arrives.
  const slow = new Readable({ read() {} });
  const late = store.upload('music/files/new/d.mp3', slow);
  await new Promise((resolve) => setTimeout(resolve, 30));
  await store.move('music/files/new', 'music/files/moved');
  slow.push(null);
  await assert.rejects(late, code(409, 'conflict'));
  assert.ok(!(await store.list('music/files')).some((e) => e.name === 'new'));
});

test('names that differ only in case or Unicode form', async (t) => {
  const { store, read } = await setup(t);
  await store.upload('gallery/files/Café.jpg', stream('1'));
  for (const name of ['café.jpg', 'Café.jpg'.normalize('NFD')]) {
    const rel = `gallery/files/${name}`;
    await assert.rejects(store.openRead(rel), code(404, 'not_found'));
    await assert.rejects(store.remove(rel), code(404, 'not_found'));
    await assert.rejects(store.upload(rel, stream('2')), code(409, 'exists'));
    await assert.rejects(store.mkdir(rel), code(409, 'exists'));
    await assert.rejects(store.move('gallery/files/README.txt', rel), code(409, 'exists'));
    assert.equal((await store.upload(rel, stream(name), { overwrite: true })).path, 'gallery/files/Café.jpg');
    assert.equal(await read('gallery/files/Café.jpg'), name);
  }
  await assert.rejects(store.upload('gallery/Files/x.jpg', stream('2')), code(409, 'exists'));
  await assert.rejects(store.writeText('about/Content.md', 'x', { version: null }), code(409, 'exists'));
  await store.move('gallery/files/Café.jpg', 'gallery/files/CAFÉ.jpg');
  assert.deepEqual((await store.list('gallery/files')).map((e) => e.name), ['CAFÉ.jpg', 'README.txt']);
});

test('move, mkdir and remove', async (t) => {
  const { store, read, marker } = await setup(t);
  await store.mkdir('music/files/a/b');
  await assert.rejects(store.mkdir('music/files/a'), code(409, 'exists'));
  await assert.rejects(store.move('music/files/a', 'music/files/a/b/c'), code(400, 'bad_path'));
  await assert.rejects(store.move('music/files/a', 'music/files/A/c'), code(400, 'bad_path'));
  await assert.rejects(store.move('music/files/a', 'music/files/README.txt'), code(409, 'exists'));
  await assert.rejects(store.move('music/files/none', 'music/files/x'), code(404, 'not_found'));
  await assert.rejects(store.remove('music/files/none'), code(404, 'not_found'));
  assert.equal((await store.move('music/files/a', 'music/files/a')).change, await marker());
  await store.move('music/files/README.txt', 'music/files/a/b/r.txt');
  await store.move('music/files/a', 'music/files/c/d');
  assert.ok(await read('music/files/c/d/b/r.txt'));

  for (const rel of ['music', 'site.yaml']) {
    await assert.rejects(store.remove(rel), code(403, 'protected'));
    await assert.rejects(store.move(rel, 'gallery/x.yaml'), code(403, 'protected'));
  }
  await assert.rejects(store.remove('site.yaml', { top: true }), code(403, 'protected'));
  await store.remove('music', { top: true });
  assert.equal(await read('music/config.yaml'), null);
  const [entry] = (await store.history()).filter((e) => e.path === 'music');
  assert.equal(entry.dir, true);
  assert.equal((await store.restore(entry.id)).path, 'music');
  assert.ok(await read('music/files/c/d/b/r.txt'));
});

test('list: folders first, only visible entries', async (t) => {
  const { store, file } = await setup(t);
  for (const n of ['b10.txt', 'b9.txt', '.x', '_x', 'x~']) await fs.writeFile(file(`music/files/${n}`), '1');
  await fs.mkdir(file('music/files/z'));
  const entries = await store.list('music/files');
  assert.deepEqual(entries.map((e) => e.name), ['z', 'b9.txt', 'b10.txt', 'README.txt']);
  assert.deepEqual(Object.keys(entries[1]), ['name', 'path', 'dir', 'size', 'mtime']);
  assert.equal(entries[1].path, 'music/files/b9.txt');
  assert.deepEqual(await store.list('music/files/none'), []);
  assert.deepEqual(await store.list('site.yaml'), []);
  assert.ok((await store.list('')).some((e) => e.path === 'site.yaml'));
});

test('openRead reads parts', async (t) => {
  const { store } = await setup(t);
  await store.upload('music/files/a.mp3', stream('0123456789'));
  await store.upload('music/files/empty.mp3', stream());
  const f = await store.openRead('music/files/a.mp3');
  const text = async (s) => Buffer.concat(await s.toArray()).toString();
  assert.equal(f.size, 10);
  assert.equal(await text(f.stream()), '0123456789');
  assert.equal(await text(f.stream(2, 4)), '234');
  assert.equal(await text((await store.openRead('music/files/empty.mp3')).stream()), '');
  await assert.rejects(store.openRead('music/files'), code(404, 'not_found'));
});

test('history: limits, order, restoring what does not exist any more', async (t) => {
  let time = Date.parse('2026-01-01');
  const { store, read, contentDir, dataDir } = await setup(t, { now: () => time });
  let version = null;
  for (let i = 0; i <= 35; i++) ({ version } = await store.writeText('about/x.md', `v${i}`, { version }));
  let list = await store.history({ path: 'about/x.md' });
  assert.equal(list.length, 30);
  assert.equal(await store.readVersion(list[0].id), 'v34');
  assert.equal(await store.readVersion(list[29].id), 'v5');
  assert.deepEqual(Object.keys(list[0]), ['id', 'path', 'time', 'kind', 'size', 'dir']);

  // The oldest one would be the first to go when the current text is kept.
  await store.restore(list[29].id);
  assert.equal(await read('about/x.md'), 'v5');
  list = await store.history({ path: 'about/x.md' });
  assert.equal(await store.readVersion(list[0].id), 'v35');

  await store.remove('about/x.md');
  list = await store.history({ path: 'about/x.md' });
  assert.deepEqual(list.slice(0, 2).map((e) => e.kind), ['deleted', 'text']);
  assert.equal(await store.readVersion(list[0].id), 'v5');
  time += 31 * DAY;
  const again = createStore({ contentDir, dataDir, now: () => time });
  await again.init();
  list = await again.history({ path: 'about/x.md' });
  assert.ok(list.length && list.every((e) => e.kind === 'text'), 'the trash is empty, versions stay');
  await again.restore(list[0].id);
  assert.equal(await read('about/x.md'), 'v5');

  assert.equal(await again.readVersion('nothing'), null);
  assert.equal(await again.readVersion('../../x'), null);
  await assert.rejects(again.restore('nothing'), code(404, 'not_found'));
});

test('a deleted folder: texts inside keep their versions, restoring replaces what is there now', async (t) => {
  const { store, read } = await setup(t);
  await store.remove('blog/posts/hello-world');
  const all = await store.history({ path: 'blog/posts/hello-world' });
  assert.deepEqual(all.map((e) => [e.kind, e.path]), [['deleted', 'blog/posts/hello-world'], ['text', 'blog/posts/hello-world/index.md']]);
  assert.equal(await store.readVersion(all[0].id), null);
  await store.writeText('blog/posts/hello-world/index.md', 'other', { version: null });
  await store.restore(all[0].id);
  assert.match(await read('blog/posts/hello-world/index.md'), /Hello world/);
  const [now] = (await store.history()).filter((e) => e.kind === 'deleted');
  await store.restore(now.id);
  assert.equal(await read('blog/posts/hello-world/index.md'), 'other');
});

test('trash on another disk, and failures in the middle lose nothing', async (t) => {
  let fail = () => false;
  const { store, read, leftovers, root, dataDir } = await setup(t, { rename: twoDisks((...a) => fail(...a)) });
  await store.upload('music/files/a/b.mp3', stream('song'));
  await fs.symlink(root, path.join(root, 'configs/music/files/a/link'));
  await store.remove('music/files/a');
  assert.equal(await read('music/files/a/b.mp3'), null);
  let [entry] = await store.history();
  await store.restore(entry.id);
  assert.equal(await read('music/files/a/b.mp3'), 'song');
  assert.deepEqual(await store.history(), []);
  assert.deepEqual(await leftovers(), []);

  // The copy is complete, but the original cannot be removed.
  fail = (from) => from.endsWith(path.join('files', 'a'));
  await assert.rejects(store.remove('music/files/a'), code(500, 'not_writable'));
  assert.equal(await read('music/files/a/b.mp3'), 'song');
  assert.deepEqual(await store.history(), []);
  assert.deepEqual(await fs.readdir(path.join(dataDir, 'trash')), []);

  // The trash cannot be moved back: the current folder returns.
  fail = () => false;
  await store.remove('music/files/a');
  [entry] = await store.history();
  await store.upload('music/files/a/new.mp3', stream('new'));
  fail = (from) => from.includes(entry.id);
  await assert.rejects(store.restore(entry.id), code(500, 'not_writable'));
  assert.equal(await read('music/files/a/new.mp3'), 'new');
  fail = () => false;
  await store.restore(entry.id);
  assert.equal(await read('music/files/a/b.mp3'), 'song');
  assert.deepEqual(await leftovers(), []);
});

test('parallel changes run one after the other', async (t) => {
  const { store, read, leftovers } = await setup(t);
  const { version } = await store.readText('about/content.md');
  const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => store.writeText('about/content.md', `text ${i}`, { version })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'conflict'));
  assert.equal(await read('about/content.md'), 'text 0');

  const uploads = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => store.upload('music/files/x/same.mp3', stream(`${i}`))));
  assert.equal(uploads.filter((r) => r.status === 'fulfilled').length, 1);
  await Promise.all(Array.from({ length: 20 }, (_, i) => store.upload(`music/files/y/${i}.mp3`, stream(`${i}`))));
  assert.equal((await store.list('music/files/y')).length, 20);
  assert.deepEqual(await leftovers(), []);
});

test('transaction: one id, nothing in between, errors do not block the queue', async (t) => {
  const { store, marker } = await setup(t);
  const order = [];
  const both = store.transaction(async () => {
    const a = await store.mkdir('music/files/a');
    assert.equal(await marker(), null, 'the marker comes last');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const [b, c] = await Promise.all([store.mkdir('music/files/b'), store.transaction(() => store.mkdir('music/files/c'))]);
    order.push('transaction');
    return [a.change, b.change, c.change];
  });
  const other = store.mkdir('music/files/d').then((r) => order.push('other') && r);
  const ids = await both;
  assert.equal(new Set(ids).size, 1);
  assert.notEqual((await other).change, ids[0]);
  assert.deepEqual(order, ['transaction', 'other']);

  await assert.rejects(store.transaction(async () => {
    await store.mkdir('music/files/e');
    throw new Error('stop');
  }), /stop/);
  const after = await marker();
  assert.notEqual(after, (await other).change, 'files have changed, so the website must know');
  assert.equal((await store.mkdir('music/files/f')).change, await marker());
});

test('readers never see half a file', async (t) => {
  const { store, read } = await setup(t, { maxUpload: 1e7 });
  let version = null;
  let stop = false;
  const reader = (async () => {
    while (!stop) {
      const text = await read('about/big.md');
      assert.ok(text === null || /^(.)\1*$/.test(text) && text.length === 200_000);
    }
  })();
  for (let i = 0; i < 20; i++) ({ version } = await store.writeText('about/big.md', String(i % 10).repeat(200_000), { version }));
  stop = true;
  await reader;
});
