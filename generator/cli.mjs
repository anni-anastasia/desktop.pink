#!/usr/bin/env node
// desktop.pink build [--content DIR] [--out DIR]   build once (static hosting)
// desktop.pink serve                               web server, rebuilds after every change
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import chokidar from 'chokidar';
import { buildTo, ContentError, placeholder, publish } from './build.mjs';
import { detectLang } from './content.mjs';
import { messages } from './messages.mjs';

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { positionals: [command], values } = parseArgs({
  allowPositionals: true,
  options: { content: { type: 'string' }, out: { type: 'string' } },
});
const env = process.env;
const cfg = {
  contentDir: path.resolve(values.content ?? env.CONTENT_DIR ?? 'content'),
  shellDir: path.resolve(env.SHELL_DIR ?? path.join(app, 'dist')),
};
const outDir = path.resolve(values.out ?? env.OUT_DIR ?? 'out');

const log = (...a) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...a);

function reportError(e, t) {
  if (e instanceof ContentError) for (const p of e.problems) log(t.error, p);
  else log(t.error, e.stack);
}
function reportSuccess(r) {
  for (const w of r.warnings) log(r.t.note, w);
  log(r.t.online, r.t.summary(r));
}

if (command === 'build') {
  try {
    reportSuccess(await buildTo(cfg, outDir));
  } catch (e) {
    reportError(e, messages(await detectLang(cfg.contentDir)));
    process.exitCode = 1;
  }
} else if (command === 'serve') {
  await serve();
} else {
  console.error('Usage: desktop.pink build [--content DIR] [--out DIR]\n       desktop.pink serve');
  process.exitCode = 2;
}

async function serve() {
  const statusFile = env.STATUS_FILE ?? '/tmp/status';
  const t = messages(await detectLang(cfg.contentDir));
  await placeholder(outDir, t.waiting);

  async function run() {
    let status = 'ok';
    try {
      const r = await publish(cfg, outDir);
      if (r.base) r.warnings.push(r.t.subpath(r.base));
      reportSuccess(r);
    } catch (e) {
      status = 'error';
      const now = messages(await detectLang(cfg.contentDir));
      reportError(e, now);
      log(now.error, now.kept);
    }
    await fs.writeFile(statusFile, status);
  }

  let timer;
  let running = false;
  let again = false;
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

  const watcher = chokidar.watch(cfg.contentDir, {
    ignoreInitial: true,
    // Docker Desktop (Windows, macOS) does not always report file changes.
    usePolling: env.WATCH_POLLING === 'true',
    ignored: (p) => p !== cfg.contentDir && /(^\..+|~|\.sw[a-z])$/.test(path.basename(p)),
  });
  watcher.on('all', () => {
    clearTimeout(timer);
    timer = setTimeout(trigger, 700);
  });
  watcher.on('error', (e) => log(t.error, e.message));
  watcher.on('ready', () => {
    log(t.watching);
    trigger();
  });

  const nginx = spawn('nginx', ['-e', 'stderr', '-c', env.NGINX_CONF ?? path.join(app, 'nginx.conf')], { stdio: 'inherit' });
  nginx.on('error', (e) => { log(t.error, e.message); process.exit(1); });
  nginx.on('exit', (code) => process.exit(code ?? 0));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => nginx.kill('SIGQUIT'));
}
