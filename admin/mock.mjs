// Invented answers for "npm run admin:ui", so that the interface can be developed without a server.
// Password: "demo". After 2FA was switched on in the panel, the code is 123456.
const field = (name, type, widget, extra = {}) => ({ path: [name], type, widget, label: name, show: true, required: false, ...extra });

const page = {
  description: 'Example with every type of field.',
  sections: [
    {
      title: 'General',
      fields: [
        field('intro', 'text', 'input', { label: 'Introduction', help: 'Shown at the top.', required: true }),
        field('about', 'markdown', 'markdown', { label: 'Text' }),
        field('speed', 'number', 'slider', { label: 'Speed', min: 1, max: 10, default: 5 }),
        field('walls', 'bool', 'switch', { label: 'Walls', default: true }),
        field('sort', 'choice', 'select', { label: 'Order', options: [{ value: 'updated', label: 'Updated' }, { value: 'stars', label: 'Stars' }], default: 'updated' }),
        field('since', 'date', 'date', { label: 'Since' }),
        field('color', 'color', 'color', { label: 'Color' }),
        field('home', 'link', 'link', { label: 'Address' }),
        field('play', 'text', 'file', { label: 'File', folder: 'files' }),
      ],
    },
    {
      title: 'Entries',
      collapsed: true,
      fields: [field('items', 'list', 'list', {
        label: 'Entries',
        of: {
          path: [], type: 'map', widget: 'list', label: 'Entry', show: true, required: false,
          fields: [
            field('name', 'text', 'input', { label: 'Name', required: true }),
            field('url', 'link', 'link', { label: 'Link' }),
            field('icon', 'icon', 'icon', { label: 'Icon' }),
            field('tags', 'list', 'tags', { label: 'Tags', of: { path: [], type: 'text', widget: 'input', label: 'Tag', show: true, required: false } }),
          ],
        },
      })],
    },
  ],
  files: [{ folder: 'files', title: 'Files', accept: ['.mp3', '.png'], folders: true, view: 'list' }],
  documents: [{ folder: 'posts', title: 'Posts', header: [field('title', 'text', 'input', { label: 'Title', required: true }), field('date', 'date', 'date', { label: 'Date' }), field('draft', 'bool', 'switch', { label: 'Draft' })], body: true }],
  texts: [{ file: 'content.md', title: 'Text' }],
  custom: false,
};

export default function mock() {
  let session = 'login';
  let twoFactor = false;
  let status = { state: 'ok', change: null, time: new Date().toISOString(), summary: '11 windows, 1 sub-pages, 0 files, blocklist: off', problems: [], warnings: ['now: an example of a note'] };
  let values = { label: 'Example', icon: '♪', settings: { intro: 'Hello', speed: 7, items: [{ name: 'First', url: 'https://example.org', tags: ['a', 'b'] }], unknown: 'must stay' } };
  let n = 0;

  const fail = (code, name, details) => ({ code, body: { error: { code: name, message: name, details } } });
  const changed = (body = {}) => {
    const change = `change-${++n}`;
    status = { ...status, state: 'building', change };
    setTimeout(() => { status = { ...status, state: 'ok', time: new Date().toISOString() }; }, 1500);
    return { body: { ...body, change } };
  };
  const current = () => ({ body: { state: session, secure: true, ...(session === 'ok' ? { twoFactor } : {}) } });

  const answers = {
    'GET /api/session': () => current(),
    'POST /api/login': ({ password, code }) => {
      if (password !== 'demo') return fail(401, 'wrong_password');
      if (twoFactor && !code) return fail(401, 'code_required');
      if (twoFactor && code !== '123456') return fail(401, 'wrong_code');
      session = 'ok';
      return current();
    },
    'POST /api/logout': () => { session = 'login'; return { code: 204 }; },
    'POST /api/password': ({ next }) => (String(next ?? '').length < 12 ? fail(400, 'weak_password') : current()),
    'GET /api/security': () => ({ body: { twoFactor, recoveryCodesLeft: twoFactor ? 10 : 0, sessions: 1 } }),
    'POST /api/2fa/setup': () => ({ body: { secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/desktop.pink:admin?secret=JBSWY3DPEHPK3PXP&issuer=desktop.pink' } }),
    'POST /api/2fa/enable': ({ code }) => {
      if (code !== '123456') return fail(403, 'wrong_code');
      twoFactor = true;
      return { body: { recoveryCodes: Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`) } };
    },
    'POST /api/2fa/disable': () => { twoFactor = false; return { code: 204 }; },
    'POST /api/2fa/recovery': () => ({ body: { recoveryCodes: Array.from({ length: 10 }, (_, i) => `ijkl${i}-mnop${i}`) } }),
    'POST /api/sessions/end': () => ({ code: 204 }),
    'GET /api/status': () => ({ body: status }),
    'GET /api/icons': () => ({ body: { version: 'v', icons: [
      { id: 'about', use: 'text', label: 'About me', icon: { text: '▣' }, state: 'shown' },
      { id: 'music', use: 'music', label: 'Music', icon: { text: '♪' }, state: 'hidden' },
      { id: 'snake', use: 'snake', label: 'Snake', icon: { text: '🐍' }, state: 'off' },
    ] } }),
    'GET /api/icons/:id': () => ({ body: { id: 'music', use: 'music', version: `v${n}`, values, page } }),
    'POST /api/icons/:id/page': () => ({ body: { page } }),
    'PUT /api/icons/:id': ({ changes }) => {
      for (const { path, value } of changes) {
        const last = path.at(-1);
        const parent = path.slice(0, -1).reduce((o, k) => (o[k] ??= {}), values);
        if (value === null) delete parent[last];
        else parent[last] = value;
      }
      return changed({ version: `v${n + 1}`, values, page });
    },
    'GET /api/files': () => ({ body: { entries: [
      { name: 'chill', path: 'music/files/chill', dir: true, size: 0, mtime: Date.now() },
      { name: 'song.mp3', path: 'music/files/song.mp3', dir: false, size: 4200000, mtime: Date.now() },
    ] } }),
    'PUT /api/file': () => changed({ path: 'music/files/new.mp3', size: 1 }),
    'POST /api/preview': ({ text }) => ({ body: { html: `<p>${String(text).replace(/[&<>]/g, '')}</p>` } }),
  };

  return {
    name: 'admin-mock',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const { pathname } = new URL(req.url, 'http://localhost');
        if (!pathname.startsWith('/api/')) return next();
        const chunks = [];
        for await (const c of req) chunks.push(c);
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { /* an upload */ }
        const exact = `${req.method} ${pathname}`;
        const answer = answers[exact] ?? answers[exact.replace(/^(\w+ \/api\/icons\/)[^/]+/, '$1:id')];
        const open = /^\/api\/(session|login)$/.test(pathname);
        const { code = 200, body: out } = !open && session === 'login' ? fail(401, 'login')
          : answer ? answer(body) : fail(404, 'not_found');
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(code === 204 ? undefined : JSON.stringify(out));
      });
    },
  };
}
