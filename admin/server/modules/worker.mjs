// Runs module.mjs and admin.mjs of one module in a thread of its own, see runner.mjs.
// So an endless loop in there cannot stop the panel, and a changed file only needs a new thread.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';

const load = async (file) => (await import(pathToFileURL(path.join(workerData.dir, file)).href)).default;
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const reason = (e) => ({ error: String(e?.message ?? e), syntax: e instanceof SyntaxError });

// JSON, because functions like load() cannot leave the thread. "show: undefined" means false, not "nothing said".
const toJson = (value) => JSON.stringify(value, (k, v) => (k === 'show' && v === undefined ? false : v));

let describe = null;
let next = 0;
const waiting = new Map();
const listFiles = (folder = '') => new Promise((resolve, reject) => {
  waiting.set(++next, { resolve, reject });
  parentPort.postMessage({ type: 'list', list: next, folder: String(folder) });
});

parentPort.on('message', async (m) => {
  if (m.type === 'files') {
    const { resolve, reject } = waiting.get(m.list);
    waiting.delete(m.list);
    if (m.error) reject(new Error(m.error));
    else resolve(m.files);
    return;
  }
  try {
    const result = await (typeof describe === 'function' ? describe({ ...m.context, listFiles }) : describe);
    parentPort.postMessage({ type: 'result', run: m.run, json: toJson(result) ?? 'null' });
  } catch (e) {
    parentPort.postMessage({ type: 'result', run: m.run, ...reason(e) });
  }
});

try {
  const module = await load('module.mjs');
  if (!isMap(module)) throw new Error('module.mjs has no "export default { … }"');
  const { icon, window, strings, settings } = module;
  parentPort.postMessage({ type: 'module', json: toJson({ icon, window, strings, settings }) });
} catch (e) {
  parentPort.postMessage({ type: 'module', ...reason(e) });
}
try {
  if (workerData.admin) {
    describe = await load('admin.mjs');
    if (typeof describe !== 'function' && !isMap(describe)) throw new Error('admin.mjs has no "export default"');
  }
  parentPort.postMessage({ type: 'ready' });
} catch (e) {
  parentPort.postMessage({ type: 'ready', ...reason(e) });
}
