// A pretend Linux terminal. Its files are in configs/<name>/filesystem, and that folder is "/".
import fs from 'node:fs/promises';

const FOLDER = 'filesystem';
const MAX_TEXT = 256 * 1024; // all texts are loaded together when the window opens
// "open" shows these in a new tab. Everything else has to be text.
const MEDIA = /\.(png|jpe?g|webp|gif|avif|svg|mp4|webm|mp3|ogg|pdf|zip)$/i;
const USER = /^[a-z_][a-z0-9_-]{0,31}$/;
const HOST = /^[a-z0-9]([a-z0-9.-]{0,62}[a-z0-9])?$/i;

// Files with a "." at the start are never published. "dot_secret" is how to ask for ".secret".
const shownName = (rel) => rel.split('/').map((name) => name.replace(/^dot_(?=[^.])/, '.')).join('/');

async function readText(file) {
  const bytes = await fs.readFile(file);
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n/g, '\n');
  } catch {
    return null;
  }
}

export default {
  icon: '>_',
  window: { title: 'BASH', width: 640, height: 420, x: 280, y: 90 },
  strings: {
    en: {
      label: 'Terminal', description: 'A small Linux terminal. Have a look around.', welcome: 'Type "help" for a list of commands.',
      help: 'These commands work here. All files are read-only.', input: 'Command line', output: 'Output', complete: 'Complete', older: 'Previous command', newer: 'Next command', run: 'Run',
    },
    de: {
      label: 'Terminal', description: 'Ein kleines Linux-Terminal. Sieh dich um.', welcome: 'Mit "help" erscheint eine Liste der Befehle.',
      help: 'Diese Befehle funktionieren hier. Alle Dateien sind schreibgeschützt.', input: 'Befehlszeile', output: 'Ausgabe', complete: 'Vervollständigen', older: 'Vorheriger Befehl', newer: 'Nächster Befehl', run: 'Ausführen',
    },
  },
  settings: {
    user: { type: 'text', default: 'guest' },
    host: { type: 'text', default: 'desktop' },
  },

  async load(ctx) {
    const { user, host } = ctx.settings;
    if (!USER.test(user)) ctx.error({ en: `settings: user: "${user}" is not a user name (a-z, 0-9, _ and -)`, de: `settings: user: "${user}" ist kein Benutzername (a-z, 0-9, _ und -)` });
    if (!HOST.test(host)) ctx.error({ en: `settings: host: "${host}" is not a computer name (a-z, 0-9, . and -)`, de: `settings: host: "${host}" ist kein Computername (a-z, 0-9, . und -)` });

    const entries = [];
    for (const { rel, file, size, mtime } of await ctx.listFiles(FOLDER)) {
      const entry = { path: shownName(rel), size, mtime };
      const skip = (en, de) => ctx.warn({ en: `${FOLDER}/${rel}: skipped, ${en}`, de: `${FOLDER}/${rel}: wird übersprungen, ${de}` });
      if (MEDIA.test(rel)) entries.push({ ...entry, url: ctx.publish(file, `files/${rel}`) });
      else if (size > MAX_TEXT) skip(`texts can have up to ${MAX_TEXT / 1024} KB`, `Texte dürfen höchstens ${MAX_TEXT / 1024} KB groß sein`);
      else {
        const text = await readText(file);
        if (text === null) skip('this is neither text (UTF-8) nor a known type of media', 'das ist weder Text (UTF-8) noch ein bekannter Medientyp');
        else entries.push({ ...entry, text });
      }
    }
    if (entries.length && !entries.some((e) => e.path.startsWith(`home/${user}/`))) {
      ctx.warn({ en: `${FOLDER}/home/${user} has no files, so the terminal starts in /`, de: `${FOLDER}/home/${user} enthält keine Dateien, das Terminal startet daher in /` });
    }
    // Only the address is part of the pages. The files are not mentioned for search engines, visitors should find them.
    return {
      data: { url: ctx.write('filesystem.json', entries) },
      description: ctx.strings.description,
      fallback: `<p>${ctx.markup.esc(ctx.strings.description)}</p>`,
    };
  },
};
