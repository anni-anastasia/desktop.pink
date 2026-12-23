// "npm run dev": shows the website from configs/ with hot reload.
// The normal generator builds into .dev/, and Vite adds the user interface from src/ and modules/.
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream';

const TYPES = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json', xml: 'application/xml', txt: 'text/plain',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  avif: 'image/avif', ico: 'image/x-icon', mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf', zip: 'application/zip',
};
const contentType = (file) => {
  const type = TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';
  return /^text|json|xml/.test(type) ? `${type}; charset=utf-8` : type;
};

// The file for an address like nginx.conf finds it, or null. Never leaves the folder.
async function findFile(dir, url) {
  let name;
  try {
    name = decodeURIComponent(url.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  const parts = name.split(/[\\/]/);
  if (name.includes('\0') || parts.some((p) => p.startsWith('.'))) return null;
  for (const file of [path.join(dir, ...parts), path.join(dir, ...parts, 'index.html')]) {
    const stat = await fs.stat(file).catch(() => null);
    if (stat?.isFile()) return { file, size: stat.size };
  }
  return null;
}

// Audio players need parts of a file to jump to a position.
function sendFile(req, res, { file, size }) {
  res.setHeader('Content-Type', contentType(file));
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Accept-Ranges', 'bytes');
  let start = 0;
  let end = size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), end);
    } else start = Math.max(0, size - Number(range[2]));
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Length', end - start + 1);
  if (req.method === 'HEAD' || !size) res.end();
  else pipeline(createReadStream(file, { start, end }), res, () => {});
}

export default function devPlugin() {
  return {
    name: 'desktop.pink',
    // Not for "vite build" and "vite preview".
    apply: (_, { command, isPreview }) => command === 'serve' && !isPreview,

    config({ root = process.cwd() }) {
      const generated = ['.dev', 'out', 'dist'].map((d) => path.resolve(root, d));
      return {
        appType: 'custom', // all pages come from the generator
        optimizeDeps: { entries: ['index.html'] },
        server: {
          watch: { ignored: [(file) => generated.some((d) => path.resolve(file) === d || path.resolve(file).startsWith(d + path.sep))] },
          // The defaults of Vite and private lists.
          fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/_private/**'] },
        },
      };
    },

    configureServer(server) {
      const { root, logger } = server.config;
      const dev = path.join(root, '.dev');
      const contentDir = path.resolve(root, process.env.CONTENT_DIR ?? 'configs');
      let current = null; // folder of the last working version
      let problem = null; // message for the error overlay
      let child, timer;
      let running = false;
      let again = false;
      let closed = false;
      let firstBuild;
      const ready = new Promise((resolve) => { firstBuild = resolve; });

      // Without an open page Vite would keep the message for the next one, but that is already up to date.
      const send = (message) => { if (server.ws.clients.size) server.ws.send(message); };

      // A new process for every build, because Node.js never loads a changed module.mjs again.
      function generate(out) {
        const port = server.httpServer?.address()?.port ?? server.config.server.port;
        const protocol = server.config.server.https ? 'https' : 'http';
        return new Promise((resolve) => {
          let stdout = '';
          let stderr = '';
          child = spawn(process.execPath, [
            '--env-file-if-exists=.env', path.join(root, 'generator/cli.mjs'), 'build', '--content', contentDir, '--out', out,
          ], {
            cwd: root,
            // DEBUG: errors of a module.mjs are shown with their stack.
            env: { DEBUG: '1', ...process.env, SITE_URL: `${protocol}://localhost:${port}`, SHELL_DIR: path.join(dev, 'shell') },
          });
          child.stdout.setEncoding('utf8').on('data', (s) => { stdout += s; });
          child.stderr.setEncoding('utf8').on('data', (s) => { stderr += s; });
          child.on('error', (e) => { stderr += e.message; });
          child.on('close', (code) => resolve({ ok: code === 0, stdout: stdout.trim(), stderr: stderr.trim() }));
        });
      }

      async function run() {
        // Two folders take turns, so that the last working version stays complete.
        const out = path.join(dev, current?.endsWith('a') ? 'b' : 'a');
        await fs.rm(out, { recursive: true, force: true });
        await fs.mkdir(path.join(dev, 'shell'), { recursive: true });
        await fs.copyFile(path.join(root, 'index.html'), path.join(dev, 'shell/index.html'));
        const { ok, stdout, stderr } = await generate(out);
        if (closed) return;
        for (const text of [stdout, stderr]) if (text) logger[ok ? 'info' : 'error'](text);
        if (ok) {
          current = out;
          problem = null;
          send({ type: 'full-reload' });
        } else {
          // Without the time and the word ERROR of the log.
          const message = stdout.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \S+ +/gm, '');
          problem = { message: message || 'The website could not be built.', stack: stderr, plugin: 'desktop.pink' };
          send({ type: 'error', err: problem });
        }
      }

      async function trigger() {
        if (running) {
          again = true;
          return;
        }
        running = true;
        do {
          again = false;
          await run().catch((e) => logger.error(e.stack));
        } while (again && !closed);
        running = false;
        firstBuild();
      }

      // Tests and views need no new build. Vite itself starts again after a change in .env.
      const matters = (file) => {
        if (/(^\..+|~|\.sw[a-z])$/.test(path.basename(file))) return false;
        if (file === contentDir || file.startsWith(contentDir + path.sep)) return true;
        const rel = path.relative(root, file).split(path.sep).join('/');
        return rel === 'index.html' || (/^(modules\/.+|generator\/[^/]+)\.mjs$/.test(rel) && !rel.endsWith('.test.mjs'));
      };
      server.watcher.add(contentDir);
      server.watcher.on('all', (_, file) => {
        if (closed || !matters(path.resolve(root, file))) return;
        clearTimeout(timer);
        timer = setTimeout(trigger, 150);
      });
      // Pages that are opened later show the mistake too.
      server.ws.on('connection', () => { if (problem) server.ws.send({ type: 'error', err: problem }); });

      // The address is part of the pages, and the port is only known now.
      if (server.httpServer) {
        server.httpServer.once('listening', trigger);
        server.httpServer.once('close', () => {
          closed = true;
          clearTimeout(timer);
          child?.kill();
        });
      } else trigger();

      async function sendPage(req, res, status, html) {
        const page = await server.transformIndexHtml('/index.html', html, req.originalUrl);
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(req.method === 'HEAD' ? undefined : page);
      }
      const reads = (req) => req.method === 'GET' || req.method === 'HEAD';

      server.middlewares.use(async (req, res, next) => {
        if (!reads(req)) return next();
        try {
          await ready;
          const found = current && await findFile(current, req.url);
          if (!found) return next();
          if (found.file.endsWith('.html')) await sendPage(req, res, 200, await fs.readFile(found.file, 'utf8'));
          else sendFile(req, res, found);
        } catch (e) {
          next(e);
        }
      });

      // Neither the generator nor Vite knows the address.
      return () => server.middlewares.use(async (req, res, next) => {
        if (!reads(req)) return next();
        try {
          if (current) await sendPage(req, res, 404, await fs.readFile(path.join(current, '404.html'), 'utf8'));
          else await sendPage(req, res, 503, '<!doctype html><html><head><title>desktop.pink</title></head><body><p>There is a mistake in the configs, see the terminal.</p></body></html>');
        } catch (e) {
          next(e);
        }
      });
    },
  };
}
