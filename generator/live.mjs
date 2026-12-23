// Builds the website again after every change, for "serve".
import fs from 'node:fs';
import path from 'node:path';
import chokidar from 'chokidar';
import { ContentError, publish } from './build.mjs';
import { detectLang } from './content.mjs';
import { messages } from './messages.mjs';
import { cleanMessage, createStatus } from './status.mjs';

// The admin panel writes a new id into this file after every change.
const MARKER = '.changed';

// online(result) is called after a build without mistakes, finished(state) after every build.
export function watchAndBuild({ cfg, outDir, log, reportError, reportSuccess, online, finished, polling = false, delay = 700, interval = 1000 }) {
  const marker = path.join(cfg.contentDir, MARKER);
  const status = createStatus(outDir);
  let built; // id of the change that the last build has seen, undefined before the first one
  let refresh = null;
  let timer, refreshTimer;
  let running = false;
  let again = false;

  const readMarker = async () => (await fs.promises.readFile(marker, 'utf8').catch(() => '')).trim().slice(0, 200) || null;
  // A full disk must not stop the web server, the website itself is still there.
  const tell = (action) => {
    try {
      action();
    } catch (e) {
      log(`status.json: ${e.message}`);
    }
  };

  async function run() {
    // Before reading the content: the panel writes the id last, so everything that belongs to it is there.
    built = await readMarker();
    tell(() => status.start(built));
    const secrets = new Map();
    const clean = (text) => cleanMessage(text, secrets, [cfg.contentDir, cfg.modulesDir, outDir]);
    let state = 'ok';
    let result;
    try {
      const r = await publish({ ...cfg, secrets }, outDir);
      if (r.base) r.warnings.push(r.t.subpath(r.base));
      reportSuccess(r);
      refresh = r.refresh;
      await online?.(r);
      result = { summary: r.t.summary(r), warnings: r.warnings.map(clean) };
    } catch (e) {
      state = 'error';
      const now = messages(await detectLang(cfg.contentDir));
      reportError(e, now);
      log(now.error, now.kept);
      // The stack of other errors is only for the log.
      const problems = e instanceof ContentError ? e.problems : [now.unexpected(String(e?.message ?? e).split('\n')[0])];
      result = { summary: '', problems: problems.map(clean) };
    }
    await finished?.(state);
    tell(() => status.end(state, result));
    // Modules with data from an API are built again after some time.
    clearTimeout(refreshTimer);
    if (refresh) refreshTimer = setTimeout(trigger, Math.min(refresh, 1440) * 60_000);
  }

  async function trigger() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    do {
      again = false;
      await run();
    } while (again);
    running = false;
  }

  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(trigger, delay);
  };

  const watcher = chokidar.watch(cfg.contentDir, {
    ignoreInitial: true,
    // Docker Desktop (Windows, macOS) does not always report file changes.
    usePolling: polling,
    ignored: (p) => p !== cfg.contentDir && /(^\..+|~|\.sw[a-z])$/.test(path.basename(p)),
  });
  watcher.on('all', changed);
  watcher.on('error', async (e) => log(messages(await detectLang(cfg.contentDir)).error, e.message));
  watcher.on('ready', async () => {
    log(messages(await detectLang(cfg.contentDir)).watching);
    trigger();
  });
  // Changes of the admin panel are found even without events. If those have already led to a build, the id is known.
  const onMarker = async () => {
    const id = await readMarker();
    if (built !== undefined && id !== built) changed();
  };
  fs.watchFile(marker, { interval }, onMarker);

  return {
    interrupt: (problem) => tell(() => status.interrupt(problem)),
    async close() {
      clearTimeout(timer);
      clearTimeout(refreshTimer);
      fs.unwatchFile(marker, onMarker);
      await watcher.close();
    },
  };
}
