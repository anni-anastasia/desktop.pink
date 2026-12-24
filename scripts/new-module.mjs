// npm run new-module <name> [-- --api | -- --game]   creates modules/<name> and configs/<name>
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import YAML from 'yaml';
import { RESERVED } from '../generator/content.mjs';
import { SLUG } from '../generator/modules.mjs';

const USAGE = 'Usage: npm run new-module <name> [-- --api | -- --game]';
const templates = fileURLToPath(new URL('./templates', import.meta.url));

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const exists = (f) => fs.access(f).then(() => true, () => false);

function readArgs() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { api: { type: 'boolean' }, game: { type: 'boolean' }, root: { type: 'string' } },
    });
  } catch (e) {
    return fail(`${e.message}\n${USAGE}`);
  }
}

// Adds a name to "desktop:" in site.yaml. Only inserts text, so that comments and spaces stay.
// Returns the new text, null if there is no list, or undefined if it is not possible.
function addToDesktop(raw, name) {
  const doc = YAML.parseDocument(raw);
  if (doc.errors.length) return undefined;
  const list = doc.get('desktop');
  if (list == null) return null;
  if (!YAML.isSeq(list)) return undefined;
  const before = list.toJSON();
  if (before.includes(name)) return raw;
  const text = YAML.parse(name) === name ? name : `'${name}'`; // 404 would be a number
  const last = list.items.at(-1);
  let at, insert;
  if (!last) {
    at = raw.indexOf('[', list.range[0]) + 1;
    insert = text;
  } else if (!last.range) return undefined;
  else if (list.flow) {
    at = last.range[1];
    insert = `, ${text}`;
  } else {
    const start = raw.lastIndexOf('\n', last.range[0] - 1) + 1;
    const end = raw.indexOf('\n', last.range[1]);
    at = end < 0 ? raw.length : end;
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    if (raw[at - 1] === '\r') at--;
    insert = eol + raw.slice(start, last.range[0]) + text;
  }
  const result = raw.slice(0, at) + insert + raw.slice(at);
  // Unusual YAML: better no change than a wrong one.
  const check = YAML.parseDocument(result);
  const same = !check.errors.length && JSON.stringify(check.toJS().desktop) === JSON.stringify([...before, name]);
  return same ? result : undefined;
}

async function main() {
  const { positionals, values } = readArgs();
  // Without "--" in front, npm keeps options for itself and passes them as variables.
  const option = (key) => values[key] ?? process.env[`npm_config_${key}`] === 'true';
  const [name] = positionals;
  if (positionals.length !== 1) fail(USAGE);
  if (option('api') && option('game')) fail(`Choose --api or --game, not both.\n${USAGE}`);
  if (!SLUG.test(name)) fail(`"${name}" is not possible: use only a-z, 0-9 and single hyphens, for example "my-module".`);
  if (RESERVED.includes(name)) fail(`The name "${name}" is reserved.`);

  const root = path.resolve(values.root ?? fileURLToPath(new URL('..', import.meta.url)));
  const moduleDir = path.join(root, 'modules', name);
  const configDir = path.join(root, 'configs', name);
  for (const dir of [moduleDir, configDir]) if (await exists(dir)) fail(`${path.relative(root, dir)} already exists. Nothing was changed.`);

  const label = name.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  const fields = {
    NAME: name, LABEL: label, FILE: name.toUpperCase(),
    CLASS: /^\d/.test(name) ? `m-${name}` : name, // a class cannot start with a digit
  };
  const template = path.join(templates, option('api') ? 'api' : option('game') ? 'game' : 'simple');
  for (const [file, dir] of [['module.mjs', moduleDir], ['admin.mjs', moduleDir], ['view.tsx', moduleDir], ['style.css', moduleDir], ['config.yaml', configDir]]) {
    const text = await fs.readFile(path.join(template, file), 'utf8');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, file), text.replace(/__([A-Z]+)__/g, (_, key) => fields[key]), { flag: 'wx' });
    console.log(`created  ${path.relative(root, path.join(dir, file))}`);
  }

  const siteFile = path.join(root, 'configs/site.yaml');
  const raw = await fs.readFile(siteFile, 'utf8').catch(() => null);
  const site = raw === null ? null : addToDesktop(raw, name);
  if (site === undefined) console.log(`\nPlease add "${name}" to "desktop:" in configs/site.yaml yourself.`);
  else if (site !== null && site !== raw) {
    await fs.writeFile(siteFile, site);
    console.log('changed  configs/site.yaml');
  }

  const steps = [
    ['npm run dev', `shows the website, open /${name}`],
    [`modules/${name}/view.tsx`, 'the window'],
    [`modules/${name}/module.mjs`, 'settings, texts and data'],
    [`modules/${name}/admin.mjs`, 'how the admin panel shows the settings'],
    [`configs/${name}/config.yaml`, 'values for this website'],
    ['MODULES.md', 'everything a module can do'],
  ];
  const width = Math.max(...steps.map(([what]) => what.length));
  console.log(`\nNext steps:\n${steps.map(([what, why]) => `  ${what.padEnd(width)}  ${why}`).join('\n')}`);
}

await main();
