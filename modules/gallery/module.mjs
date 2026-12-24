// Pictures from configs/<name>/files. Visitors get smaller copies without metadata.
const VERSION = 1; // Increase it after changes to the conversion, so that cached files are created again.
const THUMB = { width: 320, height: 240 };
const PARALLEL = 4;
// Every pixel needs 3 to 4 bytes of memory, no matter how small the file is. Phones make photos with 108 million.
const MAX_PIXELS = 110e6;
const MANY_PIXELS = 30e6;

const IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i;
const HEIC = /\.hei[cf]$/i;
const README = /^README\.txt$/i;
const KNOWN = new RegExp([IMAGE, HEIC, README].map((r) => r.source).join('|'), 'i');

const fileName = (rel) => rel.slice(rel.lastIndexOf('/') + 1);
const caption = (rel) => fileName(rel).replace(IMAGE, '');

// sharp leaves out all metadata (camera, GPS position) unless it is told to keep it. Never add keepMetadata() here.
async function convert(sharp, file, to, { quality, ...resize }, animated = false) {
  const { width, height, pages = 1, orientation = 1 } = await sharp(file).metadata();
  // Frames cannot be rotated. Animations with an orientation are very rare and become a still picture.
  animated &&= pages > 1 && orientation === 1;
  // For animations, sharp counts the pixels of all frames. Its own limit (268 million) stays for them.
  const options = { animated, failOn: 'error', ...(animated ? {} : { limitInputPixels: MAX_PIXELS }) };
  const run = () => sharp(file, options).autoOrient().resize({ withoutEnlargement: true, ...resize }).webp({ quality }).toFile(to);
  await (width * height * (animated ? pages : 1) > MANY_PIXELS ? alone(run) : run());
}

// Large pictures wait for each other.
let last = Promise.resolve();
function alone(run) {
  const result = last.then(run);
  last = result.catch(() => {});
  return result;
}

export default {
  icon: '▦',
  window: { width: 640, height: 480, x: 230, y: 70 },
  strings: {
    en: {
      label: 'Gallery', back: 'Back to the folder', previous: 'Previous picture', next: 'Next picture', play: 'Start slideshow', pause: 'Pause slideshow',
      fullscreen: 'Full screen', original: 'Download original', failed: 'This picture could not be loaded.',
    },
    de: {
      label: 'Galerie', back: 'Zurück zum Ordner', previous: 'Vorheriges Bild', next: 'Nächstes Bild', play: 'Diashow starten', pause: 'Diashow anhalten',
      fullscreen: 'Vollbild', original: 'Original herunterladen', failed: 'Dieses Bild konnte nicht geladen werden.',
    },
  },
  settings: {
    size: { type: 'number', min: 400, max: 4000, default: 1920 },
    quality: { type: 'number', min: 40, max: 100, default: 82 },
    originals: { type: 'bool', default: false },
    slideshow_seconds: { type: 'number', min: 2, max: 60, default: 5 },
  },

  async load(ctx) {
    const { default: sharp } = await import('sharp');
    sharp.cache(false); // Otherwise it can return the old content of a file that was replaced.
    const { settings, markup } = ctx;
    const size = Math.round(settings.size);
    const quality = Math.round(settings.quality);

    const files = [];
    for (const f of await ctx.listFiles('files', { types: KNOWN })) {
      if (HEIC.test(f.rel)) {
        ctx.warn({
          en: `files/${f.rel}: browsers cannot show HEIC pictures, please convert it to JPG`,
          de: `files/${f.rel}: Browser können keine HEIC-Bilder anzeigen, bitte in JPG umwandeln`,
        });
      } else if (IMAGE.test(f.rel)) files.push(f);
    }

    const add = async ({ rel, file, size: bytes, mtime }) => {
      const copy = (kind, options, animated) => ctx.cached(
        ['gallery', VERSION, kind, rel, bytes, mtime, options], '.webp', (tmp) => convert(sharp, file, tmp, options, animated));
      const large = await copy('large', { width: size, height: size, fit: 'inside', quality }, true);
      const thumb = await copy('thumb', { ...THUMB, fit: 'cover', position: 'attention', quality });
      const { width, height } = await sharp(large).metadata();
      // The old extension stays in the name, so that a.jpg and a.png get different addresses.
      return {
        path: rel,
        thumb: ctx.publish(thumb, `thumbs/${rel}.webp`),
        src: ctx.publish(large, `images/${rel}.webp`),
        width, height,
        ...(settings.originals ? { original: ctx.publish(file, `originals/${rel}`) } : {}),
      };
    };

    // A few workers share one queue, because large pictures need a lot of memory.
    const results = [];
    const queue = files.entries();
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (const [i, f] of queue) {
        try {
          results[i] = await add(f);
        } catch (e) {
          const reason = e.message.split('\n')[0];
          ctx.warn({
            en: `files/${f.rel}: the picture is skipped, it cannot be read (${reason})`,
            de: `files/${f.rel}: das Bild wird übersprungen, es ist nicht lesbar (${reason})`,
          });
        }
      }
    }));
    const images = results.filter(Boolean);

    return {
      data: { url: ctx.write('images.json', images) },
      fallback: markup.list(images.map((p) => markup.link(p.src, caption(p.path)))),
    };
  },
};
