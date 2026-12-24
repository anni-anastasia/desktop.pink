// Texts in Markdown: posts with a header, single files like content.md, and the preview.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { SLUG, tryMarkdown } from '../../../generator/modules.mjs';
import { isMap, isText, safeUrl, validDate } from '../../../generator/settings.mjs';
import { ApiError } from '../errors.mjs';
import { describeIcon } from '../modules/describe.mjs';
import { checkPath, fold } from '../paths.mjs';
import { policy } from '../policy.mjs';
import { applyChanges, readMarkdown } from '../yaml-edit.mjs';

const MAX_SLUG = 100;
const TEXT = /\.(md|txt)$/i;
const texts = {
  en: {
    required: 'This is missing', text: 'This has to be a text', bool: 'This has to be true or false', list: 'This has to be a list', map: 'This has to consist of fields',
    date: 'This has to be a date like 2026-12-31', link: 'This has to be a link', choice: 'This is not one of the possible values', number: 'This is not a possible number',
  },
  de: {
    required: 'Das fehlt noch', text: 'Das muss ein Text sein', bool: 'Das muss true oder false sein', list: 'Das muss eine Liste sein', map: 'Das muss aus Feldern bestehen',
    date: 'Das muss ein Datum wie 2026-12-31 sein', link: 'Das muss ein Link sein', choice: 'Das ist keiner der möglichen Werte', number: 'Diese Zahl ist nicht möglich',
  },
};

const badRequest = (message) => new ApiError(400, 'bad_request', message);
const notAllowed = () => new ApiError(403, 'not_allowed', 'This path cannot be used here');
const notFound = () => new ApiError(404, 'not_found', 'This document does not exist');
const unix = (text) => text.replace(/\r\n?/g, '\n'); // like the editor, so that nothing looks changed
const join = (...parts) => parts.filter(Boolean).join('/');

/* ---------- Header ---------- */

const getAt = (value, keys) => keys.reduce((v, k) => (isMap(v) ? v[k] : undefined), value);

// Everything that would stop the next build. [{ path, message }]
export function checkHeader(fields, header, lang = 'en') {
  const t = texts[lang];
  const problems = [];
  const draft = header.draft === true; // the website does not look at the rest of a draft
  const check = (f, value, at) => {
    const wrong = (message) => problems.push({ path: at, message });
    if (value == null || (value === '' && f.type !== 'text' && f.type !== 'markdown')) {
      if (f.required && !draft) wrong(t.required);
      return;
    }
    switch (f.type) {
      case 'bool': return void (typeof value === 'boolean' || wrong(t.bool));
      case 'number': return void ((typeof value === 'number' && value >= (f.min ?? -Infinity) && value <= (f.max ?? Infinity)) || wrong(t.number));
      case 'date': return void (validDate(String(value)) || wrong(t.date));
      case 'link': return void (safeUrl(value) || wrong(t.link));
      case 'choice': return void (!f.options || f.options.some((o) => o.value === value) || wrong(t.choice));
      case 'list':
        if (!Array.isArray(value)) wrong(t.list);
        else if (f.of) value.forEach((v, i) => check(f.of, v, [...at, i]));
        return;
      case 'map':
        if (!isMap(value)) wrong(t.map);
        else for (const x of f.fields ?? []) check(x, getAt(value, x.path), [...at, ...x.path]);
        return;
      default:
        if (typeof value !== 'string' && typeof value !== 'number') wrong(t.text);
        else if (f.required && !draft && !isText(value)) wrong(t.required);
    }
  };
  for (const f of fields) check(f, getAt(header, f.path), f.path);
  if (header.draft != null && typeof header.draft !== 'boolean' && !problems.some((p) => p.path[0] === 'draft')) problems.push({ path: ['draft'], message: t.bool });
  return problems;
}

function mustBeValid(fields, header, lang) {
  const problems = checkHeader(fields, header, lang);
  if (problems.length) throw new ApiError(422, 'invalid', 'Some values are not correct', { problems });
}

/* ---------- Preview ---------- */

const unescape = (s) => s.replace(/&(amp|quot|lt|gt|#39);/g, (_, n) => ({ amp: '&', quot: '"', lt: '<', gt: '>', '#39': "'" })[n]);

// The same HTML as on the website, but relative addresses lead to the files in configs/.
export function renderPreview(text, id = '', folder = '') {
  const render = (...args) => {
    const html = tryMarkdown(text, ...args);
    if (html === null) throw new ApiError(422, 'markdown', 'This text cannot be converted');
    return html;
  };
  if (!id) return render();
  // Nobody can write this name into the text to get an address changed.
  const mark = randomBytes(12).toString('hex');
  const html = render(`/${mark}/x`, `/${mark}/root`);
  return html.replaceAll(`/${mark}/root`, '').replace(new RegExp(`"/${mark}/x/([^"]*)"`, 'g'), (_, found) => {
    let name = unescape(found).replace(/[?#].*$/s, '');
    try {
      name = decodeURIComponent(name);
    } catch { /* a single % */ }
    const file = path.posix.normalize(join(id, folder, name));
    return file.startsWith(`${id}/`) ? `"/api/file?path=${encodeURIComponent(file.toWellFormed())}"` : '""';
  });
}

/* ---------- Routes ---------- */

// "describe" is replaced in tests.
export default (deps, { describe = describeIcon } = {}) => {
  const { store } = deps;

  async function pageOf(id, lang) {
    if (typeof id !== 'string' || !SLUG.test(id)) throw notAllowed();
    return (await describe(deps, id, { lang })).page;
  }

  // Only what the page of the icon names can be used here.
  // { text: true } or { area, base, slug, folder, item }: "item" is what has to be moved or deleted.
  async function find(rel, lang, { write = false } = {}) {
    const parts = checkPath(rel);
    const [id] = parts;
    const page = await pageOf(id, lang);
    if (TEXT.test(rel) && page.texts.some((t) => join(id, t.file) === rel)) return { text: true };
    for (const area of page.documents) {
      const base = join(id, area.folder);
      if (!rel.startsWith(`${base}/`)) continue;
      const [name, index, more] = rel.slice(base.length + 1).split('/');
      const folder = index === 'index.md' && more === undefined;
      if (!folder && !(index === undefined && name.endsWith('.md'))) continue;
      const item = folder ? `${base}/${name}` : rel;
      const rules = await Promise.all([rel, item].map((p) => policy(deps, p)));
      if (rules.some((r) => !r || (write && !r.write))) throw notAllowed();
      return { area, base, folder, item, slug: folder ? name : name.slice(0, -3) };
    }
    throw notAllowed();
  }

  async function findArea(id, folder, lang) {
    const area = (await pageOf(id, lang)).documents.find((a) => a.folder === folder);
    if (!area) throw notAllowed();
    const base = join(id, folder);
    checkPath(base);
    if (!await policy(deps, base)) throw notAllowed();
    return { area, base };
  }

  // Both forms have the same address on the website, so only one of them can exist.
  async function mustBeFree(base, slug, own) {
    if (typeof slug !== 'string' || !SLUG.test(slug) || slug.length > MAX_SLUG) throw new ApiError(400, 'bad_path', 'Only small letters, digits and single hyphens are possible in this name');
    const used = (await store.list(base)).find((e) => e.path !== own && [slug, `${slug}.md`].includes(fold(e.name)));
    if (used) throw new ApiError(409, 'exists', 'This name is already used', { path: used.path });
  }

  async function read(rel, found) {
    const file = await store.readText(rel);
    if (!file) {
      if (!found.text) throw notFound();
      return { header: null, body: '', version: null }; // a module can name a text that nobody has written yet
    }
    // A single text has no header, even if it starts with a line.
    const { header, body } = found.text ? { header: null, body: file.text } : readMarkdown(file.text);
    return { header, body: unix(body), version: file.version };
  }

  // "values" is there for useDraft() in the browser.
  const answer = ({ header, body, version }) => ({ header, body, version, values: { header: header ?? {}, body } });

  async function list({ query, lang }) {
    const { base } = await findArea(query.get('id'), query.get('folder') ?? '', lang);
    const documents = await Promise.all((await store.list(base)).map(async (e) => {
      if (!e.dir && !e.name.endsWith('.md')) return null;
      const rel = e.dir ? `${e.path}/index.md` : e.path;
      const entry = { slug: e.dir ? e.name : e.name.slice(0, -3), path: rel, header: null, folder: e.dir };
      try {
        const file = await store.readText(rel);
        return file && { ...entry, header: readMarkdown(file.text).header };
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        return { ...entry, problem: { code: error.code, details: error.details } };
      }
    }));
    return { documents: documents.filter(Boolean) };
  }

  // useDraft() sends one list for everything: ['header', 'title'] and ['body']. It names the file in the address.
  function splitChanges(list) {
    if (!Array.isArray(list)) throw badRequest('"changes" must be a list');
    const changes = [];
    let body;
    for (const { path: at, value } of list.map((c) => c ?? {})) {
      const [part, ...rest] = Array.isArray(at) ? at : [];
      if (part === 'body' && !rest.length) body = value ?? '';
      else if (part === 'header' && rest.length) changes.push({ path: rest, value });
      else if (part === 'header' && isMap(value)) for (const [k, v] of Object.entries(value)) changes.push({ path: [k], value: v });
      else throw badRequest('A change needs a path in "header" or "body"');
    }
    return { changes, body };
  }

  async function save({ query, body: sent, lang }) {
    const draft = query.has('path');
    const rel = draft ? query.get('path') : sent.path;
    const { version } = sent;
    const { changes, body } = draft ? splitChanges(sent.changes) : { changes: sent.changes ?? [], body: sent.body };
    if (body !== undefined && typeof body !== 'string') throw badRequest('The text is missing');
    const prefix = (e) => {
      if (draft && e.code === 'invalid') for (const p of e.details.problems) p.path = ['header', ...p.path];
      return e;
    };
    return store.transaction(async () => {
      const found = await find(rel, lang, { write: true });
      if (version === undefined) throw badRequest('"version" is missing');
      if (!Array.isArray(changes)) throw badRequest('"changes" must be a list');
      const before = await store.readText(rel);
      if (!before && !found.text) throw notFound();
      if ((before?.version ?? null) !== version) throw new ApiError(409, 'conflict', 'The file has been changed in the meantime', { version: before?.version ?? null });
      let result;
      if (found.text) {
        if (changes.length) throw badRequest('This text has no header');
        result = await store.writeText(rel, body ?? before?.text ?? '', { version });
      } else {
        try {
          mustBeValid(found.area.header, applyChanges(readMarkdown(before.text).header ?? {}, changes), lang);
        } catch (e) {
          throw prefix(e);
        }
        result = await store.editHeader(rel, changes, body, { version });
      }
      const { values } = answer(await read(rel, found));
      return { version: result.version, change: result.change, values };
    });
  }

  async function create({ body: { id, folder = '', slug, header }, lang }) {
    if (header != null && !isMap(header)) throw badRequest('"header" must consist of fields');
    return store.transaction(async () => {
      const { area, base } = await findArea(id, folder, lang);
      await mustBeFree(base, slug);
      const rel = `${base}/${slug}/index.md`;
      await find(rel, lang, { write: true });
      const values = Object.fromEntries(Object.entries(header ?? {}).filter(([, v]) => v != null));
      mustBeValid(area.header, values, lang);
      // Without a header, the website would not accept the file.
      if (!Object.keys(values).length) values.title = slug;
      const { change } = await store.editHeader(rel, Object.entries(values).map(([k, value]) => ({ path: [k], value })), '', { version: null });
      return { path: rel, change };
    });
  }

  // folder: true turns slug.md into slug/index.md, so that images can be added.
  async function rename({ body: { path: rel, slug, folder = false }, lang }) {
    return store.transaction(async () => {
      const found = await find(rel, lang, { write: true });
      if (found.text) throw notAllowed();
      if (!await store.readText(rel)) throw notFound();
      await mustBeFree(found.base, slug, found.item);
      const target = found.folder || folder === true ? `${found.base}/${slug}/index.md` : `${found.base}/${slug}.md`;
      await find(target, lang, { write: true });
      const { change } = found.folder ? await store.move(found.item, `${found.base}/${slug}`) : await store.move(rel, target);
      return { path: target, change };
    });
  }

  async function remove({ body: { path: rel }, lang }) {
    return store.transaction(async () => {
      const found = await find(rel, lang, { write: true });
      if (found.text) throw notAllowed();
      if (!await store.readText(rel)) throw notFound();
      return store.remove(found.item);
    });
  }

  return [
    {
      method: 'POST',
      path: '/api/preview',
      async handler({ body: { id, folder, text } }) {
        if (typeof text !== 'string') throw badRequest('The text is missing');
        if (id && (typeof id !== 'string' || !SLUG.test(id))) throw notAllowed();
        if (folder) checkPath(folder);
        return { html: renderPreview(unix(text), id || '', folder || '') };
      },
    },
    { method: 'GET', path: '/api/documents', handler: list },
    {
      method: 'GET',
      path: '/api/document',
      async handler({ query, lang }) {
        const rel = query.get('path') ?? '';
        return answer(await read(rel, await find(rel, lang)));
      },
    },
    { method: 'PUT', path: '/api/document', handler: save },
    { method: 'POST', path: '/api/documents', handler: create },
    { method: 'POST', path: '/api/documents/rename', handler: rename },
    { method: 'POST', path: '/api/documents/delete', handler: remove },
  ];
};
