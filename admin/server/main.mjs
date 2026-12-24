#!/usr/bin/env node
// main.mjs serve            the admin panel
// main.mjs reset-password   prints a new password and switches 2FA off
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAuth } from './auth.mjs';
import { createHttpServer } from './http.mjs';
import { createStore } from './store.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function readConfig(env = process.env) {
  return {
    contentDir: path.resolve(env.CONTENT_DIR ?? path.join(app, 'configs')),
    dataDir: path.resolve(env.DATA_DIR ?? path.join(app, 'admin-data')),
    modulesDir: path.resolve(env.MODULES_DIR ?? path.join(app, 'modules')),
    uiDir: path.resolve(env.UI_DIR ?? path.join(app, 'dist-admin')),
    statusFile: path.resolve(env.STATUS_JSON ?? path.join(app, 'out/status.json')),
    host: env.HOST ?? '0.0.0.0',
    port: Number(env.LISTEN_PORT ?? 8081),
    maxUpload: Number(env.MAX_UPLOAD_MB ?? 2048) * 1024 * 1024,
    trustProxy: env.TRUST_PROXY === 'true',
  };
}

// Every file in routes/ adds its part of the API.
export async function loadRoutes(deps) {
  const dir = fileURLToPath(new URL('./routes/', import.meta.url));
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).sort();
  const lists = await Promise.all(files.map(async (f) => (await import(pathToFileURL(path.join(dir, f)).href)).default(deps)));
  return lists.flat();
}

export async function createAdmin(config, log) {
  const store = createStore({ ...config, log });
  await store.init();
  const auth = createAuth({ dataDir: config.dataDir, trustProxy: config.trustProxy, log });
  const password = await auth.init();
  const routes = [...auth.routes, ...await loadRoutes({ config, store, auth, log })];
  return { server: createHttpServer({ config, routes, auth, log }), store, auth, password };
}

function printPassword(password) {
  const line = '='.repeat(64);
  console.log(`\n${line}\n  Password for the admin panel:  ${password}\n  You have to choose your own password at the first login.\n${line}\n`);
}

async function main() {
  const log = (...a) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), ...a);
  const config = readConfig();
  const command = process.argv[2];
  if (command === 'reset-password') {
    const auth = createAuth({ dataDir: config.dataDir, trustProxy: config.trustProxy, log });
    printPassword(await auth.resetPassword());
  } else if (command === 'serve') {
    const { server, password } = await createAdmin(config, log);
    server.listen(config.port, config.host, () => {
      log(`Admin panel on port ${config.port}`);
      if (password) printPassword(password);
    });
    for (const sig of ['SIGTERM', 'SIGINT']) {
      process.on(sig, () => {
        server.close(() => process.exit(0));
        server.closeIdleConnections();
        setTimeout(() => process.exit(0), 5000).unref();
      });
    }
  } else {
    console.error('Usage: main.mjs serve | reset-password');
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(await fs.realpath(process.argv[1])).href) {
  await main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
