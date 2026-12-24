import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import mock from './mock.mjs';

const file = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const target = process.env.ADMIN_API;

// A build of its own, so that nothing of the panel can end up in the public website.
export default defineConfig(({ command }) => ({
  root: file('./ui'),
  publicDir: false,
  plugins: [react(), ...(command === 'serve' && !target ? [mock()] : [])],
  resolve: { alias: { '@admin': file('./ui/kit.tsx') } },
  build: { outDir: file('../dist-admin'), emptyOutDir: true, assetsInlineLimit: 0 },
  server: {
    port: 5174,
    fs: { allow: [file('..')], deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/_private/**', '**/admin-data/**'] },
    // The server compares Origin and Host, so the host must stay. Not '/api', that would also catch the file api.ts.
    ...(target ? { proxy: { '^/api/': { target, changeOrigin: false } } } : {}),
  },
}));
