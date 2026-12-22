import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative paths: the generator inserts the address prefix (see generator/render.mjs).
  base: './',
  plugins: [react()],
  // No data: URLs, so that a strict Content-Security-Policy works.
  build: { assetsInlineLimit: 0 },
});
