import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { buildSite } from '../../generator/testing.mjs';
import music from './module.mjs';

// A tiny WAV file, on request with title, artist and cover in an ID3 tag.
export function wav({ seconds = 1, title, artist, cover, hz = 0 } = {}) {
  const rate = 8000;
  const chunk = (id, data) => {
    const head = Buffer.alloc(8);
    head.write(id, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };
  const fmt = Buffer.alloc(16);
  [[1, 0], [1, 2]].forEach(([v, at]) => fmt.writeUInt16LE(v, at)); // PCM, mono
  fmt.writeUInt32LE(rate, 4);
  fmt.writeUInt32LE(rate, 8);
  fmt.writeUInt16LE(1, 12);
  fmt.writeUInt16LE(8, 14);
  const sound = Buffer.from(Array.from({ length: rate * seconds }, (_, i) => 128 + (hz ? Math.round(12 * Math.sin((i * hz * 2 * Math.PI) / rate)) : 0)));

  const frame = (id, data) => {
    const head = Buffer.alloc(10);
    head.write(id, 'latin1');
    head.writeUInt32BE(data.length, 4);
    return Buffer.concat([head, data]);
  };
  const text = (s) => Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
  const frames = Buffer.concat([
    ...(title ? [frame('TIT2', text(title))] : []),
    ...(artist ? [frame('TPE1', text(artist))] : []),
    ...(cover ? [frame('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), cover]))] : []),
  ]);
  const n = frames.length;
  const id3 = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]), frames]);
  return chunk('RIFF', Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('data', sound), ...(n ? [chunk('id3 ', id3)] : [])]));
}

const tracksOf = async (s, id = 'music') => JSON.parse(await s.read(`${id}/tracks.json`));

test('music: list of tracks with tags, folders and natural order', async () => {
  const cover = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#f0f' } }).png().toBuffer();
  const s = await buildSite({
    'music/config.yaml': 'label: Tunes\n',
    'music/files/README.txt': 'read me',
    'music/files/10.wav': wav(),
    'music/files/2.wav': wav({ seconds: 2 }),
    'music/files/_draft.wav': wav(),
    'music/files/My Jazz/README.txt': 'read me',
    'music/files/My Jazz/a #1.wav': wav({ title: 'Größe', artist: 'A & B', cover }),
    'music/files/My Jazz/b.wav': wav({ title: 'Second', cover }),
  });
  const tracks = await tracksOf(s);
  assert.deepEqual(tracks.map((t) => t.path), ['2.wav', '10.wav', 'My Jazz/a #1.wav', 'My Jazz/b.wav']);
  assert.deepEqual([tracks[0].title, tracks[0].duration, tracks[0].cover], ['2', 2, null]);
  assert.deepEqual([tracks[2].title, tracks[2].artist, tracks[2].src], ['Größe', 'A & B', '/music/files/My%20Jazz/a%20%231.wav']);

  // The same cover is published once, and small.
  assert.match(tracks[2].cover, /^\/music\/covers\/\w+\.webp$/);
  assert.equal(tracks[2].cover, tracks[3].cover);
  const { format, width, height } = await sharp(await s.read(tracks[2].cover.slice(1), null)).metadata();
  assert.deepEqual([format, width, height], ['webp', 256, 256]);

  const files = await s.files();
  assert.ok(files.includes('music/files/My Jazz/a #1.wav'));
  assert.ok(!files.some((f) => /README|_draft/.test(f)));
  assert.deepEqual(s.warnings, []);
  assert.deepEqual(s.app('music').data, { tracks: '/music/tracks.json', play: null });
  assert.match(await s.read('music/index.html'), /<a href="\/music\/files\/2\.wav"/);
});

test('music: a broken file or cover is only a warning', async () => {
  const s = await buildSite({
    'music/config.yaml': 'label: M\n',
    'music/files/broken.mp3': 'this is not music',
    'music/files/empty.flac': '',
    'music/files/cover.wav': wav({ title: 'Fine', cover: Buffer.from('not an image') }),
    'music/files/ok.wav': wav(),
    'music/files/notes.pdf': 'x',
  });
  const tracks = await tracksOf(s);
  assert.deepEqual(tracks.map((t) => [t.title, t.duration]), [['broken', null], ['Fine', 1], ['empty', null], ['ok', 1]]);
  for (const name of ['broken.mp3', 'empty.flac', 'cover.wav', 'notes.pdf']) {
    assert.equal(s.warnings.filter((w) => w.includes(name)).length, 1, name);
  }
  assert.equal(s.warnings.length, 4);
});

test('music: background music', async () => {
  const build = (play, more = {}) => buildSite({
    'music/config.yaml': `settings:\n  background: { enabled: true, play: '${play}' }\n`,
    'music/files/chill/a.wav': wav(), ...more,
  });
  for (const [play, expected] of [['', ''], ['chill/', 'chill'], ['chill/a.wav', 'chill/a.wav']]) {
    const s = await build(play);
    assert.equal(s.app('music').data.play, expected);
    assert.deepEqual(s.app('music').settings.background, { enabled: true, play, volume: 0.3, shuffle: true });
    assert.deepEqual(s.warnings, []);
  }
  const s = await build('chil');
  assert.equal(s.app('music').data.play, null);
  assert.equal(s.warnings.length, 1);
  assert.match(s.warnings[0], /no music found.*"chil"/);
  const de = await build('chil', { 'site.yaml': 'title: T\nurl: https://example.org\nlang: de\n' });
  assert.match(de.warnings[0], /keine Musik.*"chil"/);
});

test('music: works without files, and with a second icon', async () => {
  const s = await buildSite({ 'music/config.yaml': 'label: M\n', 'radio/config.yaml': 'use: music\n', 'radio/files/a.wav': wav() });
  assert.deepEqual(await tracksOf(s), []);
  assert.equal((await tracksOf(s, 'radio'))[0].src, '/radio/files/a.wav');
  assert.deepEqual(s.warnings, []);
});

test('music: the same texts in both languages', () => {
  assert.deepEqual(Object.keys(music.strings.en), Object.keys(music.strings.de));
});
