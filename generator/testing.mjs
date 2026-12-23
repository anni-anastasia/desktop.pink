// Helper for the tests of modules: builds a small website in a temporary folder.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTo } from './build.mjs';

const modulesDir = fileURLToPath(new URL('../modules', import.meta.url));

// files: { 'music/config.yaml': '…', 'music/files/a.mp3': Buffer }, relative to configs/
export async function buildSite(files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'desktop-pink-test-'));
  const all = { 'site.yaml': 'title: T\nurl: https://example.org\n', ...files };
  for (const [name, data] of Object.entries(all)) {
    const file = path.join(root, 'configs', name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  }
  await fs.mkdir(path.join(root, 'shell'));
  await fs.writeFile(path.join(root, 'shell/index.html'), '<html lang="en"><head><!--head--></head><body><!--boot--><!--fallback--></body></html>');
  const out = path.join(root, 'out');
  const result = await buildTo({ contentDir: path.join(root, 'configs'), shellDir: path.join(root, 'shell'), cacheDir: path.join(root, 'cache'), modulesDir }, out);
  const read = (f, encoding = 'utf8') => fs.readFile(path.join(out, f), encoding);
  const { site } = JSON.parse((await read('index.html')).match(/id="boot">(.*?)<\/script>/s)[1]);
  return {
    root, out, read, site, warnings: result.warnings, connect: result.connect,
    app: (id) => site.apps.find((a) => a.id === id),
    files: async () => (await fs.readdir(out, { recursive: true })).sort(),
  };
}
