// Fonts and React are part of every website, so their licenses are published with it.
import fs from 'node:fs';

const packages = ['react', 'react-dom', 'scheduler', '@fontsource/silkscreen', '@fontsource/ibm-plex-mono'];
const text = packages.map((name) => {
  const { version, license } = JSON.parse(fs.readFileSync(`node_modules/${name}/package.json`, 'utf8'));
  return `${name} ${version} (${license})\n\n${fs.readFileSync(`node_modules/${name}/LICENSE`, 'utf8').trim()}\n`;
});
fs.writeFileSync('dist/licenses.txt', text.join(`\n${'-'.repeat(72)}\n\n`));
