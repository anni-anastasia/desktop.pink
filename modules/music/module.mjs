// Music from configs/<name>/files. Titles and covers are read while building and kept in the cache.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

const VERSION = 1; // change it if the cached files below get another content
const TYPES = /(^|\/)readme\.txt$|\.(mp3|m4a|ogg|opus|flac|wav)$/i;
const COVER = 256;

// Works on a few files at the same time and keeps the order.
async function mapSome(items, work, limit = 4) {
  const result = [];
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const i = next++;
      result[i] = await work(items[i]);
    }
  }));
  return result;
}

async function readTags(file) {
  const { parseFile, selectCover } = await import('music-metadata');
  const { common, format } = await parseFile(file, { duration: true });
  if (!format.duration && !format.sampleRate) throw new Error('no audio found');
  return { common, format, picture: selectCover(common.picture)?.data ?? null };
}

export default {
  icon: '♪',
  window: { title: 'PLAYER.EXE', width: 460, height: 500, x: 240, y: 70 },
  strings: {
    en: {
      label: 'Music', player: 'Player', nothing: 'Nothing is playing', open: 'Open the player',
      play: 'Play', pause: 'Pause', previous: 'Previous track', next: 'Next track', seek: 'Position',
      volume: 'Volume', mute: 'Mute', shuffle: 'Shuffle',
      repeat_off: 'Repeat: off', repeat_all: 'Repeat: all', repeat_one: 'Repeat: one track',
      broken: 'Cannot be played:', failed: 'The list of tracks could not be loaded.', retry: 'Try again',
    },
    de: {
      label: 'Musik', player: 'Player', nothing: 'Es läuft nichts', open: 'Player öffnen',
      play: 'Abspielen', pause: 'Pause', previous: 'Voriger Titel', next: 'Nächster Titel', seek: 'Position',
      volume: 'Lautstärke', mute: 'Stumm', shuffle: 'Zufällige Reihenfolge',
      repeat_off: 'Wiederholen: aus', repeat_all: 'Wiederholen: alle', repeat_one: 'Wiederholen: ein Titel',
      broken: 'Nicht abspielbar:', failed: 'Die Titelliste konnte nicht geladen werden.', retry: 'Nochmal versuchen',
    },
  },
  settings: {
    background: {
      type: 'map',
      fields: {
        enabled: { type: 'bool', default: false },
        play: { type: 'text', default: '' }, // file or folder in files/, '' is everything
        volume: { type: 'number', min: 0, max: 1, default: 0.3 },
        shuffle: { type: 'bool', default: true },
      },
    },
  },

  async load(ctx) {
    const { esc, link, list } = ctx.markup;
    const found = (await ctx.listFiles('files', { types: TYPES })).filter((f) => !/\.txt$/i.test(f.rel));

    const tags = await mapSome(found, async ({ rel, file, size, mtime }) => {
      try {
        const json = await ctx.cached(['tags', VERSION, rel, size, mtime], '.json', async (tmp) => {
          const { common, format, picture } = await readTags(file);
          await fs.writeFile(tmp, JSON.stringify({
            title: common.title?.trim() || null,
            artist: common.artist?.trim() || null,
            album: common.album?.trim() || null,
            track: common.track?.no ?? null,
            duration: format.duration ? Math.round(format.duration) : null,
            cover: picture && createHash('sha256').update(picture).digest('hex').slice(0, 16),
          }));
        });
        return JSON.parse(await fs.readFile(json, 'utf8'));
      } catch (e) {
        ctx.warn({
          en: `files/${rel}: cannot read title and duration (${e.message})`,
          de: `files/${rel}: Titel und Dauer sind nicht lesbar (${e.message})`,
        });
        return {};
      }
    });

    // Tracks of an album usually have the same cover, it is published only once.
    const covers = new Map();
    for (const [i, { rel, file, size, mtime }] of found.entries()) {
      const { cover } = tags[i];
      if (!cover || covers.has(cover)) continue;
      try {
        const image = await ctx.cached(['cover', VERSION, rel, size, mtime], '.webp', async (tmp) => {
          const { default: sharp } = await import('sharp');
          const { picture } = await readTags(file);
          await sharp(picture, { limitInputPixels: 60e6 }).rotate().resize(COVER, COVER, { fit: 'cover' }).webp({ quality: 78 }).toFile(tmp);
        });
        covers.set(cover, ctx.publish(image, `covers/${cover}.webp`));
      } catch (e) {
        covers.set(cover, null);
        ctx.warn({ en: `files/${rel}: cannot read the cover (${e.message})`, de: `files/${rel}: Das Cover ist nicht lesbar (${e.message})` });
      }
    }

    const tracks = found.map(({ rel, file }, i) => {
      const { title, artist = null, album = null, track = null, duration = null, cover } = tags[i];
      return {
        path: rel, src: ctx.publish(file, `files/${rel}`),
        title: title ?? rel.slice(rel.lastIndexOf('/') + 1).replace(/\.\w+$/, ''),
        artist, album, track, duration, cover: covers.get(cover) ?? null,
      };
    });

    // null: no background music
    let play = null;
    const { background } = ctx.settings;
    if (background.enabled) {
      const wanted = background.play.trim().replace(/^\/+|\/+$/g, '');
      if (tracks.some((t) => !wanted || t.path === wanted || t.path.startsWith(`${wanted}/`))) play = wanted;
      else {
        ctx.warn({
          en: `background: no music found for play: "${wanted}" in files/`,
          de: `background: keine Musik für play: "${wanted}" in files/ gefunden`,
        });
      }
    }

    return {
      data: { tracks: ctx.write('tracks.json', tracks), play },
      fallback: list(tracks.map((t) => link(t.src, t.title) + (t.artist ? ` – ${esc(t.artist)}` : ''))),
    };
  },
};
