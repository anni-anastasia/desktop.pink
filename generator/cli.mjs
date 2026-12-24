#!/usr/bin/env node
// desktop.pink build [--content DIR] [--out DIR]   build once (static hosting)
// desktop.pink serve                               web server, rebuilds after every change
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildTo, ContentError, placeholder } from './build.mjs';
import { detectLang } from './content.mjs';
import { watchAndBuild } from './live.mjs';
import { messages } from './messages.mjs';

const app = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { positionals: [command], values } = parseArgs({
  allowPositionals: true,
  options: { content: { type: 'string' }, out: { type: 'string' } },
});
const env = process.env;
const cfg = {
  contentDir: path.resolve(values.content ?? env.CONTENT_DIR ?? 'configs'),
  modulesDir: path.resolve(env.MODULES_DIR ?? path.join(app, 'modules')),
  shellDir: path.resolve(env.SHELL_DIR ?? path.join(app, 'dist')),
  url: env.SITE_URL || undefined, // replaces the address in site.yaml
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
  // nginx.conf includes this file. It names the hosts that modules may contact from the browser.
  const cspFile = env.CSP_FILE ?? '/tmp/csp.conf';
  const csp = (hosts) => `add_header Content-Security-Policy "${[
    "default-src 'self'", `connect-src ${["'self'", ...hosts].join(' ')}`, "img-src 'self' https:", "media-src 'self' https:",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'",
  ].join('; ')}" always;\n`;
  let policy = csp([]);
  await fs.writeFile(cspFile, policy);
  let nginx;
  const t = messages(await detectLang(cfg.contentDir));
  await placeholder(outDir, t.waiting);

  const live = watchAndBuild({
    cfg, outDir, log, reportError, reportSuccess,
    polling: env.WATCH_POLLING === 'true',
    async online(r) {
      if (csp(r.connect) === policy) return;
      policy = csp(r.connect);
      await fs.writeFile(cspFile, policy);
      nginx?.kill('SIGHUP');
    },
    finished: (state) => fs.writeFile(statusFile, state),
  });
  // Without this, the admin panel would wait for a build that nobody finishes.
  process.on('exit', () => live.interrupt(t.interrupted));

  nginx = spawn('nginx', ['-e', 'stderr', '-c', env.NGINX_CONF ?? path.join(app, 'nginx.conf')], { stdio: 'inherit' });
  nginx.on('error', (e) => { log(t.error, e.message); process.exit(1); });
  nginx.on('exit', (code) => process.exit(code ?? 0));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => nginx.kill('SIGQUIT'));
}
