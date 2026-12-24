import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { buildSite } from '../../generator/testing.mjs';

const image = (width, height, background = '#c04080') => sharp({ create: { width, height, channels: 3, background } });
const png = image(60, 40).png().toBuffer();
const build = async (files, config = 'label: Gallery\n') => {
  const s = await buildSite({ 'gallery/config.yaml': config, ...files });
  return { ...s, images: JSON.parse(await s.read('gallery/images.json')) };
};

test('publishes a thumbnail and a large version, and lists them by folder', async () => {
  const s = await build({
    'gallery/files/README.txt': 'Put pictures here',
    'gallery/files/big one.jpg': await image(1000, 500).jpeg().toBuffer(),
    'gallery/files/trip/day 1/small.png': await png,
    'gallery/files/_draft/secret.png': await png,
  }, 'settings: { size: 400 }\n');
  assert.deepEqual(s.images, [
    { path: 'big one.jpg', thumb: '/gallery/thumbs/big%20one.jpg.webp', src: '/gallery/images/big%20one.jpg.webp', width: 400, height: 200 },
    // Small pictures are not enlarged.
    { path: 'trip/day 1/small.png', thumb: '/gallery/thumbs/trip/day%201/small.png.webp', src: '/gallery/images/trip/day%201/small.png.webp', width: 60, height: 40 },
  ]);
  const thumb = await sharp(await s.read('gallery/thumbs/big one.jpg.webp', null)).metadata();
  assert.deepEqual([thumb.format, thumb.width, thumb.height], ['webp', 320, 240]);

  assert.deepEqual(s.app('gallery').data, { url: '/gallery/images.json' });
  assert.match(await s.read('gallery/index.html'), /<a href="\/gallery\/images\/big%20one\.jpg\.webp">big one<\/a>/);
  // README and originals are not published, and nothing is worth a warning.
  assert.deepEqual((await s.files()).filter((f) => /README|secret|originals|\.(jpg|png)$/.test(f)), []);
  assert.deepEqual(s.warnings.filter((w) => w.includes('files/')), []);
});

test('applies the orientation and removes all metadata', async () => {
  // Left half red, right half blue. Orientation 6: turn it clockwise, then red is at the top.
  const photo = await image(200, 100, '#f00')
    .composite([{ input: await image(100, 100, '#00f').png().toBuffer(), left: 100, top: 0 }])
    .jpeg().withExif({ IFD0: { Make: 'SecretCam' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 31/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '13/1 24/1 0/1' } })
    .withMetadata({ orientation: 6 }).toBuffer();
  const before = await sharp(photo).metadata();
  assert.equal(before.orientation, 6);
  assert.ok(before.exif.includes('SecretCam'), 'the test picture has EXIF data');
  assert.ok(before.exif.includes(Buffer.from([0x25, 0x88])) || before.exif.includes(Buffer.from([0x88, 0x25])), 'the test picture has GPS data');

  const s = await build({ 'gallery/files/photo.jpg': photo });
  assert.deepEqual([s.images[0].width, s.images[0].height], [100, 200]);
  for (const f of ['images', 'thumbs']) {
    const data = await s.read(`gallery/${f}/photo.jpg.webp`, null);
    const meta = await sharp(data).metadata();
    for (const key of ['exif', 'xmp', 'iptc', 'orientation']) assert.equal(meta[key], undefined, `${f}: ${key}`);
    for (const chunk of ['EXIF', 'XMP ', 'SecretCam']) assert.ok(!data.includes(chunk), `${f}: ${chunk}`);
  }
  const { data, info } = await sharp(await s.read('gallery/images/photo.jpg.webp', null)).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x, y) => [...data.subarray((y * info.width + x) * info.channels).subarray(0, 3)];
  const [top, bottom] = [pixel(50, 20), pixel(50, 180)];
  assert.ok(top[0] > 200 && top[2] < 60, `red at the top: ${top}`);
  assert.ok(bottom[2] > 200 && bottom[0] < 60, `blue at the bottom: ${bottom}`);
});

test('pictures with the same name and another extension do not collide', async () => {
  const s = await build({
    'gallery/files/a.jpg': await image(30, 20).jpeg().toBuffer(),
    'gallery/files/a.png': await png,
  });
  assert.deepEqual(s.images.map((p) => [p.path, p.width]), [['a.jpg', 30], ['a.png', 60]]);
  assert.equal(new Set(s.images.flatMap((p) => [p.src, p.thumb])).size, 4);
});

test('animations stay animated in the large version only', async () => {
  const frames = await Promise.all(['#f00', '#0f0', '#00f'].map((c) => image(40, 30, c).png().toBuffer()));
  const s = await build({ 'gallery/files/move.gif': await sharp(frames, { join: { animated: true } }).gif({ delay: [100, 100, 100] }).toBuffer() });
  assert.deepEqual([s.images[0].width, s.images[0].height], [40, 30]);
  assert.equal((await sharp(await s.read('gallery/images/move.gif.webp', null)).metadata()).pages, 3);
  assert.equal((await sharp(await s.read('gallery/thumbs/move.gif.webp', null)).metadata()).pages ?? 1, 1);
});

test('small files with far too many pixels are skipped', async () => {
  const bomb = await sharp({ create: { width: 12_000, height: 12_000, channels: 3, background: '#000' } }).png().toBuffer();
  const s = await build({ 'gallery/files/bomb.png': bomb, 'gallery/files/ok.png': await png });
  assert.deepEqual(s.images.map((p) => p.path), ['ok.png']);
  assert.match(s.warnings.find((w) => w.includes('bomb.png')), /skipped.*pixel limit/);
});

test('broken files and HEIC only cause a warning', async () => {
  const jpg = await image(400, 300).jpeg().toBuffer();
  const s = await build({
    'gallery/files/broken.jpg': 'this is not a picture',
    'gallery/files/half.jpg': jpg.subarray(0, jpg.length / 2),
    'gallery/files/IMG_1.HEIC': 'x',
    'gallery/files/movie.mov': 'x',
    'gallery/files/ok.png': await png,
  });
  assert.deepEqual(s.images.map((p) => p.path), ['ok.png']);
  for (const [name, text] of [['broken.jpg', /skipped/], ['half.jpg', /skipped/], ['IMG_1.HEIC', /convert it to JPG/], ['movie.mov', /not published/]]) {
    const found = s.warnings.filter((w) => w.includes(name));
    assert.equal(found.length, 1, name);
    assert.match(found[0], text);
  }
  assert.deepEqual((await s.files()).filter((f) => /broken|half|IMG_1|movie/.test(f)), []);
});

test('originals are published only on request', async () => {
  const files = { 'gallery/files/trip/a.png': await png };
  assert.equal((await build(files)).images[0].original, undefined);
  const s = await build(files, 'settings: { originals: true }\n');
  assert.equal(s.images[0].original, '/gallery/originals/trip/a.png');
  assert.deepEqual(await s.read('gallery/originals/trip/a.png', null), await png);
});
