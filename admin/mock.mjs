// Invented answers for "npm run admin:ui", so that the interface can be developed without a server.
// Password: "demo", or "first" for a password that has to be changed. After 2FA was switched on in the panel, the code
// is 123456 and the recovery code abcd0-efgh0. Five wrong attempts have to wait.
// The page "Demo form" can end the session and more: POST /api/mock/<name>.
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
        field('note', 'text', 'textarea', { label: 'Note', placeholder: 'Several lines' }),
        field('size', 'choice', 'radio', { label: 'Size', options: [{ value: 's', label: 'Small' }, { value: 'l', label: 'Large' }], default: 's' }),
        field('count', 'number', 'number', { label: 'Number', min: 0, max: 100, unit: 'px', default: 12 }),
        field('symbol', 'icon', 'icon', { label: 'Icon', default: '♪' }),
        field('cover', 'image', 'image', { label: 'Image', folder: 'files' }),
        field('words', 'list', 'tags', { label: 'Words', default: ['one', 'two'], of: { path: [], type: 'text', widget: 'input', label: 'Word', show: true, required: false } }),
        field('secret', 'text', 'input', { label: 'Never shown', show: false }),
        field('play', 'text', 'file', { label: 'File', folder: 'files' }),
      ],
    },
    {
      title: 'Nested',
      help: 'A map in a map, and a list of simple texts.',
      fields: [
        field('background', 'map', 'input', { label: 'Background', fields: [
          field('volume', 'number', 'slider', { label: 'Volume', min: 0, max: 1, step: 0.1, default: 0.3 }),
          field('more', 'map', 'input', { label: 'More', fields: [field('shuffle', 'bool', 'switch', { label: 'Shuffle' })] }),
        ] }),
        field('lines', 'list', 'list', { label: 'Lines', of: { path: [], type: 'text', widget: 'input', label: 'Line', show: true, required: false } }),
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
  let secure = true;
  let password = 'demo';
  let wrong = 0;
  let blocked = 0;
  let twoFactor = false;
  let status = { state: 'ok', change: null, time: new Date().toISOString(), summary: '11 windows, 1 sub-pages, 0 files, blocklist: off', problems: [], warnings: ['now: an example of a note'] };
  let values = { label: 'Example', icon: '♪', settings: { intro: 'Hello', speed: 7, items: [{ name: 'First', url: 'https://example.org', tags: ['a', 'b'] }, { name: 'Second', icon: '★' }, { url: 'https://example.com' }], lines: ['First line', 'Second line'], unknown: 'must stay' } };
  let n = 0;
  let version = 'v0';

  const fail = (code, name, details) => ({ code, body: { error: { code: name, message: name, details } } });
  const changed = (body = {}) => {
    const change = `change-${++n}`;
    status = { ...status, state: 'building', change };
    const broken = values.settings?.intro === 'broken';
    setTimeout(() => {
      status = { ...status, state: broken ? 'error' : 'ok', time: new Date().toISOString(), problems: broken ? ['music: intro: an example of a problem'] : [] };
    }, 1500);
    return { body: { ...body, change } };
  };
  const current = () => ({ body: { state: session, secure, ...(session === 'ok' ? { twoFactor } : {}) } });

  const answers = {
    'GET /api/session': () => current(),
    'POST /api/login': ({ password: typed, code }) => {
      if (blocked > Date.now()) return fail(429, 'too_many', { retryAfter: Math.ceil((blocked - Date.now()) / 1000) });
      const no = (name) => {
        if (++wrong % 5 === 0) blocked = Date.now() + 10_000;
        return fail(401, name);
      };
      if (typed !== password && typed !== 'first') return no('wrong_password');
      if (twoFactor && !code) return fail(401, 'code_required');
      if (twoFactor && !['123456', 'abcd0-efgh0'].includes(code)) return no('wrong_code');
      wrong = 0;
      session = typed === 'first' ? 'change-password' : 'ok';
      return current();
    },
    'POST /api/logout': () => { session = 'login'; return { code: 204 }; },
    'POST /api/password': ({ current: old, next }) => {
      if (old !== password && old !== 'first') return fail(403, 'wrong_password');
      if (String(next ?? '').length < 12) return fail(400, 'weak_password');
      password = next;
      session = 'ok';
      return current();
    },
    'GET /api/security': () => ({ body: { twoFactor, recoveryCodesLeft: twoFactor ? 10 : 0, sessions: 1 } }),
    'POST /api/2fa/setup': ({ password: typed }) => (typed !== password ? fail(403, 'wrong_password') : { body: { secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/desktop.pink:admin?secret=JBSWY3DPEHPK3PXP&issuer=desktop.pink' } }),
    'POST /api/2fa/enable': ({ code }) => {
      if (code !== '123456') return fail(403, 'wrong_code');
      twoFactor = true;
      return { body: { recoveryCodes: Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`) } };
    },
    'POST /api/2fa/disable': ({ password: typed, code }) => {
      if (typed !== password) return fail(403, 'wrong_password');
      if (code !== '123456') return fail(403, 'wrong_code');
      twoFactor = false;
      return { code: 204 };
    },
    'POST /api/2fa/recovery': ({ password: typed, code }) => (typed !== password ? fail(403, 'wrong_password') : code !== '123456' ? fail(403, 'wrong_code') : { body: { recoveryCodes: Array.from({ length: 10 }, (_, i) => `ijkl${i}-mnop${i}`) } }),
    'POST /api/sessions/end': () => ({ code: 204 }),
    'GET /api/status': () => ({ body: status }),
    'GET /api/icons': () => ({ body: { version: 'v', icons: [
      { id: 'about', use: 'text', label: 'About me', icon: { text: '▣' }, state: 'shown' },
      { id: 'music', use: 'music', label: 'Music', icon: { text: '♪' }, state: 'hidden' },
      { id: 'snake', use: 'snake', label: 'Snake', icon: { text: '🐍' }, state: 'off' },
    ] } }),
    'GET /api/icons/:id': () => ({ body: { id: 'music', use: 'music', version, values, page } }),
    'POST /api/icons/:id/page': () => ({ body: { page } }),
    'PUT /api/icons/:id': ({ changes, version: old }) => {
      if (old !== version) return fail(409, 'conflict');
      const next = structuredClone(values);
      for (const { path, value } of changes) {
        const last = path.at(-1);
        const parent = path.slice(0, -1).reduce((o, k) => (o[k] ??= {}), next);
        if (value === null) delete parent[last];
        else parent[last] = value;
      }
      const { intro, count, items = [] } = next.settings ?? {};
      const problems = [
        ...(intro ? [] : [{ path: ['settings', 'intro'], message: 'intro is missing' }]),
        ...(count === undefined || typeof count === 'number' ? [] : [{ path: ['settings', 'count'], message: 'count has to be a number' }]),
        ...items.flatMap((e, i) => (e.name ? [] : [{ path: ['settings', 'items', i, 'name'], message: `items: #${i + 1}: name is missing` }])),
      ];
      if (problems.length) return fail(422, 'invalid', { problems: [...problems, { path: ['settings', 'secret'], message: 'an example without a visible field' }] });
      values = next;
      version = `v${n + 1}`;
      return changed({ version, values, page });
    },
    'POST /api/mock/expire': () => { session = 'login'; return { code: 204 }; },
    'POST /api/mock/first': () => { session = 'login'; password = 'first'; return { code: 204 }; },
    'POST /api/mock/insecure': () => { session = 'login'; secure = false; return { code: 204 }; },
    'POST /api/mock/conflict': () => {
      version = `other${++n}`;
      values = { ...values, settings: { ...values.settings, note: 'Changed elsewhere' } };
      return { code: 204 };
    },
    'GET /api/files': (_, query) => ({ body: { entries: query.get('path') !== 'music/files' ? [] : [
      { name: 'chill', path: 'music/files/chill', dir: true, size: 0, mtime: Date.now() },
      { name: 'cover.png', path: 'music/files/cover.png', dir: false, size: 42000, mtime: Date.now() },
      { name: 'song.mp3', path: 'music/files/song.mp3', dir: false, size: 4200000, mtime: Date.now() },
    ] } }),
    'PUT /api/file': () => changed({ path: 'music/files/new.mp3', size: 1 }),
    'POST /api/preview': ({ text }) => ({ body: { html: `<p>${String(text).replace(/[&<>]/g, '')}</p>` } }),
  };

  return {
    name: 'admin-mock',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const { pathname, searchParams } = new URL(req.url, 'http://localhost');
        if (!pathname.startsWith('/api/')) return next();
        const chunks = [];
        for await (const c of req) chunks.push(c);
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { /* an upload */ }
        const exact = `${req.method} ${pathname}`;
        const answer = answers[exact] ?? answers[exact.replace(/^(\w+ \/api\/icons\/)[^/]+/, '$1:id')];
        const open = /^\/api\/(session|login)$/.test(pathname);
        const { code = 200, body: out } = !open && session === 'login' ? fail(401, 'login')
          : !open && session === 'change-password' && !/^\/api\/(password|logout)$/.test(pathname) ? fail(403, 'change_password')
          : answer ? answer(body, searchParams) : fail(404, 'not_found');
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(code === 204 ? undefined : JSON.stringify(out));
      });
    },
  };
}
