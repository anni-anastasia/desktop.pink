// Starts a thread for a module when it is needed, and again after its files have changed.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const deferred = () => {
  const d = {};
  d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }));
  d.promise.catch(() => {}); // it may fail before somebody waits for it
  return d;
};

// "node --check" knows the line, import() does not.
const syntaxLine = (file) => new Promise((resolve) => {
  execFile(process.execPath, ['--check', file], { timeout: 5000 }, (e, _, stderr) => resolve(e ? /:(\d+)\r?\n/.exec(stderr)?.[1] : null));
});

export function createRunner({ modulesDir, loadTimeout = 10_000, runTimeout = 3000, idle = 30_000, pause = 10_000 }) {
  const entries = new Map(); // name -> { stamp, module, thread, failed, failedAt }

  // Messages are shown in the panel and must not contain absolute paths.
  const clean = (text) => String(text).split('\n')[0]
    .replaceAll('file://', '').replaceAll(encodeURI(modulesDir), 'modules').replaceAll(modulesDir, 'modules')
    .replace(/(?<![\w:/.])(?:[a-z]:)?[\\/](?:[^\s'":\\/]+[\\/])+/gi, '').slice(0, 300);

  async function stampOf(name) {
    const dir = path.join(modulesDir, name);
    const files = (await fs.readdir(dir, { recursive: true }).catch(() => [])).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).sort();
    const stats = await Promise.all(files.map((f) => fs.stat(path.join(dir, f)).then((s) => `${f} ${s.mtimeMs} ${s.size}`, () => f)));
    return { stamp: stats.join('\n'), admin: files.includes('admin.mjs') };
  }

  function start(name, entry) {
    const dir = path.join(modulesDir, name);
    const thread = { ready: deferred(), runs: new Map(), next: 0, timer: null };
    // Without the environment, it may contain secrets.
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), {
      workerData: { dir, admin: entry.admin }, env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    const stop = (message) => {
      if (thread.stopped) return;
      thread.stopped = true;
      clearTimeout(thread.timer);
      if (entry.thread === thread) entry.thread = null;
      const error = new Error(message);
      entry.module.reject(error);
      thread.ready.reject(error);
      for (const run of thread.runs.values()) run.reject(error);
      worker.terminate();
    };
    const failure = async ({ error, syntax }, file) => {
      const line = syntax && await syntaxLine(path.join(dir, file));
      return new Error(`${line ? `${file}, line ${line}: ` : ''}${clean(error)}`);
    };
    worker.on('message', async (m) => {
      if (m.type === 'module') m.json ? entry.module.resolve(JSON.parse(m.json)) : entry.module.reject(await failure(m, 'module.mjs'));
      else if (m.type === 'ready') {
        clearTimeout(thread.timer);
        rest();
        m.error ? thread.ready.reject(await failure(m, 'admin.mjs')) : thread.ready.resolve();
      } else if (m.type === 'result') {
        const run = thread.runs.get(m.run);
        m.error === undefined ? run?.resolve(JSON.parse(m.json)) : run?.reject(new Error(clean(m.error)));
      } else if (m.type === 'list') {
        const run = [...thread.runs.values()].at(-1);
        const answer = await (run?.listFiles(m.folder) ?? Promise.resolve([])).then((files) => ({ files }), (e) => ({ error: clean(e.message) }));
        if (!thread.stopped) worker.postMessage({ type: 'files', list: m.list, ...answer });
      }
    });
    worker.on('error', (e) => stop(clean(e?.message ?? e)));
    worker.on('exit', () => stop('it has stopped unexpectedly'));

    // A thread without work ends after a while, and never keeps the process alive.
    const rest = () => {
      if (thread.stopped) return;
      worker.unref();
      thread.timer = setTimeout(() => stop('idle'), idle).unref();
    };
    thread.timer = setTimeout(() => stop(`no answer after ${loadTimeout / 1000} seconds`), loadTimeout);
    thread.stop = stop;
    // One after the other, so that each run has its own listFiles.
    let queue = Promise.resolve();
    thread.run = (context, listFiles) => {
      const result = queue.then(async () => {
        await thread.ready.promise;
        const run = Object.assign(deferred(), { listFiles });
        const number = ++thread.next;
        if (thread.stopped) throw new Error('it has stopped unexpectedly');
        clearTimeout(thread.timer);
        worker.ref();
        thread.runs.set(number, run);
        thread.timer = setTimeout(() => stop(`no answer after ${runTimeout / 1000} seconds`), runTimeout);
        worker.postMessage({ type: 'run', run: number, context });
        try {
          return await run.promise;
        } finally {
          thread.runs.delete(number);
          clearTimeout(thread.timer);
          rest();
        }
      });
      queue = result.catch(() => {});
      return result;
    };
    return thread;
  }

  async function open(name) {
    const { stamp, admin } = await stampOf(name);
    let entry = entries.get(name);
    if (entry?.stamp !== stamp) {
      entry?.thread?.stop('the module has changed');
      entry = { stamp, admin, module: deferred(), thread: null };
      entries.set(name, entry);
      entry.thread = start(name, entry);
    }
    return entry;
  }

  return {
    /** { icon, window, strings, settings } of module.mjs. Throws an error with a message that can be shown. */
    module: async (name) => (await open(name)).module.promise,
    /** What admin.mjs returns, null without one. */
    async describe(name, context, listFiles) {
      const entry = await open(name);
      if (!entry.admin) return null;
      // Otherwise every request would wait for the same endless loop.
      if (entry.failed && Date.now() - entry.failedAt < pause) throw entry.failed;
      entry.thread ??= start(name, entry);
      const { thread } = entry;
      try {
        const result = await thread.run(context, listFiles);
        entry.failed = null;
        return result;
      } catch (e) {
        if (entries.has(name) && entries.get(name) !== entry) return this.describe(name, context, listFiles); // changed in this moment
        if (thread.stopped) Object.assign(entry, { failed: e, failedAt: Date.now() });
        throw e;
      }
    },
    close() {
      for (const e of entries.values()) e.thread?.stop('closed');
      entries.clear();
    },
  };
}
