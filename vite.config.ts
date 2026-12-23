import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import devPlugin from './scripts/dev-plugin.mjs';

export default defineConfig({
  // Relative paths: the generator inserts the address prefix (see generator/render.mjs).
  base: './',
  plugins: [react(), devPlugin()],
  // Modules import everything they need from the desktop with this name.
  resolve: { alias: { '@kit': fileURLToPath(new URL('./src/kit.tsx', import.meta.url)) } },
  // No data: URLs, so that a strict Content-Security-Policy works.
  build: { assetsInlineLimit: 0 },
});
