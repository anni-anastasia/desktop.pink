// The real panel with a throwaway copy of configs/, for development: npm run admin:try -- 8181 [5181]
// Password: "try the panel". Panel server on the first port, Vite with the interface on the second one.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { watchAndBuild } from '../generator/live.mjs';
import { createAdmin, readConfig } from './server/main.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [port = '8181', uiPort = '5181'] = process.argv.slice(2);
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'admin-try-'));
const contentDir = path.join(dir, 'configs');
const outDir = path.join(dir, 'out');
await fs.cp(path.join(app, 'configs'), contentDir, { recursive: true });
await fs.mkdir(outDir);

const log = (...a) => console.log(...a);
const config = readConfig({ CONTENT_DIR: contentDir, DATA_DIR: path.join(dir, 'data'), STATUS_JSON: path.join(outDir, 'status.json'), HOST: '127.0.0.1', LISTEN_PORT: port });
const { server, password } = await createAdmin(config, log);
await new Promise((r) => { server.listen(config.port, config.host, r); });

// Choose a password, so that the first login does not ask for a new one.
const own = 'try the panel';
const base = `http://127.0.0.1:${port}`;
const post = (address, body, cookie = '', key = '') => fetch(base + address, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, Cookie: cookie, 'X-Session-Key': key }, body: JSON.stringify(body) });
const login = await post('/api/login', { password });
await post('/api/password', { current: password, next: own }, login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), (await login.json()).key);

const live = watchAndBuild({
  cfg: { contentDir, modulesDir: config.modulesDir, shellDir: path.join(app, 'dist') }, outDir, log,
  reportError: (e) => log('ERROR', e.problems ?? e.stack), reportSuccess: (r) => log('ONLINE', r.t.summary(r)),
});
const ui = spawn('npx', ['vite', '--config', 'admin/vite.config.ts', '--port', uiPort, '--strictPort', '--host', '127.0.0.1'], { cwd: app, stdio: 'inherit', env: { ...process.env, ADMIN_API: base } });
log(`Panel:    http://127.0.0.1:${uiPort}   password: ${own}\nServer:   ${base}\nContent:  ${contentDir}\nWebsite:  ${outDir}/current`);

const stop = async () => {
  ui.kill();
  await live.close();
  await fs.rm(dir, { recursive: true, force: true });
  process.exit(0);
};
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, stop);
