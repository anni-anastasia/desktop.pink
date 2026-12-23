// node scripts/licenses.mjs [dist | dist-admin]
// Fonts, React and other packages are part of the finished website, so their licenses are published with it.
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const CONFIGS = { dist: 'vite.config.ts', 'dist-admin': 'admin/vite.config.ts' };
const [target = 'dist'] = process.argv.slice(2);
if (!Object.hasOwn(CONFIGS, target)) throw new Error(`Unknown folder "${target}" (possible: ${Object.keys(CONFIGS).join(', ')})`);

// Bundles once more without writing anything, and asks Vite which files it has used.
// Fonts are only mentioned in CSS, they are found by the original names of the assets.
let root; // the names are relative to the root of the Vite config
const folders = new Set();
const add = (file) => {
  const folder = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(file)?.[0];
  if (folder && !file.includes('\0')) folders.add(folder);
};
await build({
  configFile: CONFIGS[target],
  logLevel: 'error',
  build: { write: false },
  plugins: [{
    name: 'licenses',
    configResolved(config) { root = config.root; },
    generateBundle(_, bundle) {
      for (const id of this.getModuleIds()) add(id);
      for (const file of Object.values(bundle)) for (const name of file.originalFileNames ?? []) add(path.resolve(root, name));
    },
  }],
});

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

function license(folder) {
  const { name, version, license: type, author } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  const file = fs.readdirSync(folder).find((f) => /^(licen[sc]e|copying)(\.(md|txt))?$/i.test(f));
  let text = file && fs.readFileSync(path.join(folder, file), 'utf8').trim();
  if (!text) {
    const holder = typeof author === 'string' ? author : author?.name;
    // Some packages only name the license.
    if (type === 'MIT' && holder) text = `Copyright (c) ${holder}\n\n${MIT}`;
    else {
      console.warn(`licenses: ${name} has no license file, please check it (${type ?? 'unknown license'})`);
      text = 'This package has no license file.';
    }
  }
  return { name, text: `${name} ${version} (${type ?? 'unknown'})\n\n${text}\n` };
}

const list = [...folders].map(license).sort((a, b) => (a.name < b.name ? -1 : 1));
if (!list.some((l) => l.name === 'react')) throw new Error('No packages found, the search in scripts/licenses.mjs does not work any more');
fs.writeFileSync(path.join(target, 'licenses.txt'), list.map((l) => l.text).join(`\n${'-'.repeat(72)}\n\n`));
