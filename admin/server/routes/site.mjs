// site.yaml, blocklist, favicon and the icons of the desktop.
import path from 'node:path';
import { Readable } from 'node:stream';
import { BACKGROUND_LIMITS, BACKGROUND_TYPES, RESERVED, SITE_KEYS } from '../../../generator/content.mjs';
import { messages, UI } from '../../../generator/messages.mjs';
import { importModule, listModules, SLUG } from '../../../generator/modules.mjs';
import { isMap, isText, readSettings } from '../../../generator/settings.mjs';
import { favicon, loadTheme, PRESETS, TOKENS } from '../../../generator/theme.mjs';
import { ApiError } from '../errors.mjs';
import { fold } from '../paths.mjs';
import { BLOCKLIST, checkSite, checkTheme } from '../site/check.mjs';
import {
  findBrands, iconOf, idsOf, PLACEHOLDER_IMAGE, placeholders, readIcons, readModules, textsNeeded,
} from '../site/icons.mjs';
import { applyChanges } from '../yaml-edit.mjs';

const SITE = 'site.yaml';
const FAVICONS = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon' };
const FAVICON_LIMIT = 1024 * 1024;
const MAX_LABEL = 100;
const MAX_ID = 60;

const texts = {
  en: {
    here: 'Write your text here.', label: `At most ${MAX_LABEL} characters`, long: `At most ${MAX_ID} characters`,
    background: 'The background image of the website is in this folder. Choose another background first.',
    picture: 'This file is not a picture of this type.',
  },
  de: {
    here: 'Schreibe hier deinen Text.', label: `Höchstens ${MAX_LABEL} Zeichen`, long: `Höchstens ${MAX_ID} Zeichen`,
    background: 'Das Hintergrundbild der Website liegt in diesem Ordner. Wähle zuerst einen anderen Hintergrund.',
    picture: 'Diese Datei ist kein Bild dieser Art.',
  },
};

const invalid = (problems) => new ApiError(422, 'invalid', 'Some values are not correct', { problems });
const notFound = () => new ApiError(404, 'not_found', 'Not found');

// The first bytes must fit to the type, so that a renamed file does not become a broken favicon.
const looksLike = {
  svg: (b) => /<svg[\s>]/i.test(b.toString('utf8')),
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  ico: (b) => b.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0])),
};

async function readSmall(req, limit) {
  const tooLarge = () => new ApiError(413, 'too_large', 'The file is too large', { limit });
  if (Number(req.headers['content-length']) > limit) throw tooLarge();
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default (deps) => {
  const { config, store } = deps;
  const { contentDir, modulesDir } = config;

  async function readSite() {
    const site = await store.readYaml(SITE);
    if (!site) throw new ApiError(404, 'not_found', 'site.yaml does not exist');
    return site;
  }

  /* ---------- site.yaml ---------- */

  async function getSite({ lang }) {
    const { values, version } = await readSite();
    return {
      version, values,
      options: {
        keys: SITE_KEYS, presets: PRESETS, tokens: TOKENS, strings: UI, backgroundTypes: BACKGROUND_TYPES, backgroundLimits: BACKGROUND_LIMITS,
        icons: (await readIcons(deps, values, lang)).map(({ id, label, icon, state, window }) => ({ id, label, icon, state, window })),
      },
    };
  }

  const putSite = ({ body: { changes, version }, lang }) => store.transaction(async () => {
    const site = await readSite();
    const after = applyChanges(site.values, changes);
    // After a conflict the numbers in "changes" mean nothing, and editYaml() answers with 409.
    if (version === site.version) {
      const problems = await checkSite(after, {
        keys: new Set(changes.map((c) => String(c.path[0]))), lang, contentDir,
        icons: await readIcons(deps, after, lang), blocklistExists: !!await store.readText(BLOCKLIST, { internal: true }),
      });
      if (problems.length) throw invalid(problems);
    }
    const { values, version: next, change } = await store.editYaml(SITE, changes, { version });
    return { version: next, values, change };
  });

  /* ---------- Blocklist ---------- */

  async function getBlocklist() {
    const { values: { blocklist } } = await readSite();
    const file = await store.readText(BLOCKLIST, { internal: true });
    return {
      text: file?.text ?? '', version: file?.version ?? null, active: blocklist != null,
      // Another file was entered by hand. It is not opened here.
      ...(blocklist != null && blocklist !== BLOCKLIST ? { other: String(blocklist) } : {}),
    };
  }

  function putBlocklist({ body: { text, version, active } }) {
    if (typeof text !== 'string' || typeof active !== 'boolean') throw new ApiError(400, 'bad_request', '"text" and "active" are needed');
    return store.transaction(async () => {
      const site = await readSite();
      const file = await store.readText(BLOCKLIST, { internal: true });
      if (version !== (file?.version ?? null)) throw new ApiError(409, 'conflict', 'The file has been changed in the meantime', { version: file?.version ?? null });
      const wanted = active ? BLOCKLIST : null;
      const activate = () => (wanted === (site.values.blocklist ?? null) ? null
        : store.editYaml(SITE, [{ path: ['blocklist'], value: wanted }], { version: site.version }));
      let changed = [];
      const write = () => (text || file || active ? store.writeText(BLOCKLIST, text, { version, internal: true }) : null);
      // An active list without a file would stop the build.
      if (active) changed = [await write(), await activate()];
      else changed = [await activate(), await write()];
      return { ...await getBlocklist(), change: changed.filter(Boolean).at(-1)?.change ?? null };
    });
  }

  /* ---------- Favicon ---------- */

  const listFavicons = async () => (await store.list('')).filter((e) => !e.dir && Object.keys(FAVICONS).some((type) => e.name === `favicon.${type}`));
  async function getFavicon() {
    const [own] = await listFavicons();
    return own ? { name: own.name, size: own.size, mtime: own.mtime } : { name: null };
  }

  // What the website shows, also without an own file.
  async function faviconImage({ req, res }) {
    const [own] = await listFavicons();
    let bytes;
    if (own) bytes = own.size > FAVICON_LIMIT * 5 ? null : Buffer.concat(await (await store.openRead(own.name)).stream().toArray());
    else {
      const quiet = { t: messages('en'), problems: [], warnings: [] };
      const { values } = await readSite();
      bytes = Buffer.from(favicon(loadTheme(values.theme, quiet) ?? loadTheme(null, quiet)));
    }
    if (!bytes) throw notFound();
    res.writeHead(200, {
      'Content-Type': own ? FAVICONS[own.name.split('.')[1]] : FAVICONS.svg, 'Content-Length': bytes.length,
      'Content-Security-Policy': "sandbox; default-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : bytes);
    return res;
  }

  async function putFavicon({ req, query, lang }) {
    try {
      const type = query.get('type');
      if (!Object.hasOwn(FAVICONS, type)) throw new ApiError(415, 'file_type', 'This type of file is not possible here', { accept: Object.keys(FAVICONS).map((k) => `.${k}`) });
      const bytes = await readSmall(req, Math.min(FAVICON_LIMIT, config.maxUpload ?? Infinity));
      if (!looksLike[type](bytes)) throw new ApiError(415, 'wrong_picture', texts[lang].picture);
      return await store.transaction(async () => {
        const name = `favicon.${type}`;
        const old = await listFavicons();
        let { change } = await store.upload(name, Readable.from([bytes]), { overwrite: true });
        // The generator takes the first one it finds.
        for (const e of old) if (e.name !== name) ({ change } = await store.remove(e.name));
        return { ...await getFavicon(), change };
      });
    } catch (e) {
      req.resume();
      throw e;
    }
  }

  const deleteFavicon = () => store.transaction(async () => {
    const all = await listFavicons();
    if (!all.length) throw notFound();
    let change;
    for (const e of all) ({ change } = await store.remove(e.name));
    return { name: null, change };
  });

  /* ---------- Icons ---------- */

  async function getIcons({ lang }) {
    const { values, version } = await readSite();
    const icons = await readIcons(deps, values, lang);
    const known = icons.map((i) => i.id);
    // Names without a folder stop the build. The next PUT removes them.
    const missing = [...new Set([...idsOf(values.desktop), ...idsOf(values.hidden)])].filter((id) => !known.includes(id)).map(String);
    return { icons, version, ...(missing.length ? { missing } : {}) };
  }

  const putDesktop = ({ body: { desktop, hidden, version }, lang }) => store.transaction(async () => {
    const site = await readSite();
    if (version === undefined) throw new ApiError(400, 'bad_request', '"version" is missing');
    if (version !== site.version) throw new ApiError(409, 'conflict', 'The file has been changed in the meantime', { version: site.version });
    if (!Array.isArray(desktop) || !Array.isArray(hidden)) throw new ApiError(400, 'bad_request', '"desktop" and "hidden" must be lists');
    const before = await readIcons(deps, site.values, lang);
    const wanted = new Set([...desktop, ...hidden]);

    // "enabled: false" would still win over the lists.
    const enable = [];
    for (const { id, state } of before) {
      if (state !== 'off' || !wanted.has(id)) continue;
      const file = await store.readYaml(`${id}/config.yaml`);
      if (file?.values.enabled === false) enable.push({ id, version: file.version });
    }
    const changes = [{ path: ['desktop'], value: desktop }];
    if (hidden.length || site.values.hidden != null) changes.push({ path: ['hidden'], value: hidden });
    const start = site.values.start_windows;
    if (Array.isArray(start)) {
      const windows = before.filter((i) => i.window && wanted.has(i.id)).map((i) => i.id);
      changes.push({ path: ['start_windows'], value: start.filter((id) => windows.includes(id)) });
    }
    const after = applyChanges(site.values, changes);
    const icons = before.map((i) => ({ ...i, state: wanted.has(i.id) ? 'shown' : 'off' }));
    const problems = await checkSite(after, { keys: new Set(['desktop', 'hidden']), icons, contentDir, lang });
    if (problems.length) throw invalid(problems);

    for (const { id, version: v } of enable) await store.editYaml(`${id}/config.yaml`, [{ path: ['enabled'], value: null }], { version: v });
    const { version: next, change } = await store.editYaml(SITE, changes, { version });
    return { version: next, change };
  });

  async function checkNew({ id, use, label, settings }, lang, siteLang) {
    const t = messages(lang);
    const problems = [];
    const add = (key, message) => problems.push({ path: [key], message });
    if (typeof id !== 'string' || !SLUG.test(id)) add('id', t.slug('id', id ?? ''));
    else if (id.length > MAX_ID) add('id', texts[lang].long);
    else if (RESERVED.includes(id)) add('id', t.reserved('id', id));
    if (label != null && (typeof label !== 'string' || label.length > MAX_LABEL)) add('label', texts[lang].label);
    if (settings != null && !isMap(settings)) add('settings', t.mapping('settings'));
    const available = await listModules(modulesDir);
    if (!available.includes(use)) add('use', t.noModule('use', String(use ?? ''), available));
    if (problems.length) throw invalid(problems);

    // The same name as a file or as "Music" would be one folder on macOS.
    if ((await store.list('')).some((e) => fold(e.name) === fold(id))) throw new ApiError(409, 'exists', 'This name is already used', { path: id });

    const module = await importModule(modulesDir, use).catch(() => { throw invalid([{ path: ['use'], message: t.moduleFailed(id, use, 'module.mjs') }]); });
    const values = placeholders(module.settings, settings ?? {});
    for (const key of Object.keys(settings ?? {})) if (!Object.hasOwn(module.settings ?? {}, key)) problems.push({ path: ['settings', key], message: t.unknownKey('settings', key) });
    const needsImage = [];
    for (const [key, d] of Object.entries(module.settings ?? {})) {
      const found = [];
      await readSettings({ [key]: d }, { [key]: values[key] }, 'settings', {
        t, problems: found, warnings: [], base: '', markdown: () => '',
        icon: (v) => iconOf(v, contentDir), image: (v) => { if (v === PLACEHOLDER_IMAGE) needsImage.push(v); return v === PLACEHOLDER_IMAGE ? v : null; },
      });
      problems.push(...found.map((message) => ({ path: ['settings', key], message })));
    }
    if (problems.length) throw invalid(problems);

    const files = (await textsNeeded(modulesDir, use)).map((name) => [name, `${isText(label) ? `# ${label.trim()}\n\n` : ''}${texts[/^de\b/i.test(String(siteLang)) ? 'de' : 'en'].here}\n`]);
    return { values, files, needsImage: needsImage.length > 0 };
  }

  const createIcon = ({ body, lang }) => store.transaction(async () => {
    const site = await readSite();
    const { id, use, label } = body;
    const { values, files, needsImage } = await checkNew(body, lang, site.values.lang);
    if (site.values.desktop != null && !Array.isArray(site.values.desktop)) throw invalid([{ path: ['desktop'], message: messages(lang).list('site.yaml: desktop') }]);

    // "use" is always written, because the generator does not accept an empty file.
    let { change } = await store.editYaml(`${id}/config.yaml`, [
      { path: ['use'], value: use },
      ...(isText(label) ? [{ path: ['label'], value: label.trim() }] : []),
      ...(Object.keys(values).length ? [{ path: ['settings'], value: values }] : []),
    ], { version: null });
    for (const [name, text] of files) ({ change } = await store.writeText(`${id}/${name}`, text, { version: null }));
    if (needsImage) ({ change } = await store.upload(`${id}/${PLACEHOLDER_IMAGE}`, Readable.from([Buffer.from(favicon(loadTheme(null, { t: messages('en'), problems: [], warnings: [] })))])));

    // Last, so that a build in this moment does not miss the folder. Without a list, every icon is shown.
    const changes = [];
    if (site.values.desktop != null) changes.push({ path: ['desktop'], value: [...site.values.desktop.filter((x) => x !== id), id] });
    if (idsOf(site.values.hidden).includes(id)) changes.push({ path: ['hidden'], value: site.values.hidden.filter((x) => x !== id) });
    if (changes.length) ({ change } = await store.editYaml(SITE, changes, { version: site.version }));
    return { id, change };
  });

  const deleteIcon = ({ params: { id }, lang }) => store.transaction(async () => {
    const site = await readSite();
    if (!(await readIcons(deps, site.values, lang)).some((i) => i.id === id)) throw notFound();
    const bg = site.values.background;
    if (isMap(bg) && (bg.type ?? 'stars') === 'image' && isText(bg.image) && path.posix.normalize(String(bg.image)).startsWith(`${id}/`)) {
      throw new ApiError(409, 'in_use', texts[lang].background);
    }
    const changes = ['desktop', 'hidden', 'start_windows'].filter((key) => idsOf(site.values[key]).includes(id))
      .map((key) => ({ path: [key], value: site.values[key].filter((x) => x !== id) }));
    if (changes.length) await store.editYaml(SITE, changes, { version: site.version });
    return store.remove(id, { top: true });
  });

  return [
    { method: 'GET', path: '/api/site', handler: getSite },
    { method: 'PUT', path: '/api/site', handler: putSite },
    { method: 'POST', path: '/api/theme', handler: async ({ body: { theme }, lang }) => checkTheme(theme, lang) },
    { method: 'GET', path: '/api/blocklist', handler: getBlocklist },
    { method: 'PUT', path: '/api/blocklist', handler: putBlocklist },
    { method: 'GET', path: '/api/favicon', handler: getFavicon },
    { method: 'PUT', path: '/api/favicon', raw: true, handler: putFavicon },
    { method: 'DELETE', path: '/api/favicon', handler: deleteFavicon },
    { method: 'GET', path: '/api/favicon/image', cookieOnly: true, handler: faviconImage },
    { method: 'GET', path: '/api/modules', handler: async ({ lang }) => ({ modules: await readModules(deps, lang) }) },
    { method: 'GET', path: '/api/icons', handler: getIcons },
    { method: 'PUT', path: '/api/desktop', handler: putDesktop },
    { method: 'POST', path: '/api/icons', handler: createIcon },
    { method: 'DELETE', path: '/api/icons/:id', handler: deleteIcon },
    { method: 'GET', path: '/api/icon', handler: async ({ query }) => ({ icon: await iconOf((query.get('value') ?? '').slice(0, 300), contentDir) }) },
    { method: 'GET', path: '/api/brands', handler: async ({ query }) => findBrands((query.get('q') ?? '').slice(0, 60), contentDir) },
  ];
};
