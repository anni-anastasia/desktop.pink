// status.json tells the admin panel how the last build went, see admin/CONTRACT.md.
// It is next to the folder "current", which is the only one nginx serves.
import fs from 'node:fs';
import path from 'node:path';

const STATES = ['building', 'ok', 'error'];
const texts = (v) => (Array.isArray(v) ? v.map(String) : []);

export function createStatus(outDir) {
  const file = path.join(outDir, 'status.json');
  let now = { change: null, state: null, time: null, summary: '', problems: [], warnings: [] };
  try {
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (STATES.includes(old.state)) now = { ...now, ...old, summary: String(old.summary ?? ''), problems: texts(old.problems), warnings: texts(old.warnings) };
  } catch { /* first start, or the file is damaged */ }

  // Synchronous, because it must also work while the process ends. The file is tiny.
  function write(changes) {
    now = { ...now, ...changes, time: new Date().toISOString() };
    const tmp = path.join(outDir, '.status.json.tmp');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(tmp, `${JSON.stringify(now)}\n`, { mode: 0o644 });
    fs.renameSync(tmp, file);
  }

  return {
    // The result of the previous build stays until this one has ended.
    start: (change) => write({ change, state: 'building' }),
    end: (state, { summary, problems = [], warnings = [] }) => write({ state, summary, problems, warnings }),
    // For the end of the process. Also repairs a "building" that a killed process has left behind.
    interrupt(problem) {
      if (now.state === 'building') write({ state: 'error', summary: '', problems: [problem], warnings: [] });
    },
  };
}

// Removes the values of secrets and the folders of the container from a message.
// secrets: Map of name -> value
export function cleanMessage(text, secrets, folders = []) {
  const forms = [...secrets].flatMap(([name, v]) => [
    v, encodeURIComponent(v), JSON.stringify(v).slice(1, -1), new URLSearchParams([['', v]]).toString().slice(1),
  ].map((form) => [form, `[${name}]`]));
  // Longest first: one form can be a part of another one.
  forms.sort((a, b) => b[0].length - a[0].length);
  let result = String(text);
  for (const [form, name] of forms) result = result.replaceAll(form, () => name);
  for (const folder of folders) result = result.replaceAll(folder + path.sep, '');
  return result;
}
