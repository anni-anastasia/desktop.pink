// Which paths the file routes may touch: what the module of an icon declares in "files", "documents" and "texts" of its
// admin.mjs, and the folders its settings choose files from. Pictures for the whole website are always possible.
import { RESERVED } from '../../generator/content.mjs';
import { hidden, SLUG } from '../../generator/modules.mjs';
import { areasOf } from './modules/describe.mjs';
import { IMAGES, ROOT_FILES } from './modules/fields.mjs';
import { fold } from './paths.mjs';

const DOCUMENTS = [...ROOT_FILES, '.md'];
const KEEP = 2000; // a list of files asks for the same icon again and again

export const extension = (name) => /\.[^./]+$/.exec(name)?.[0].toLowerCase() ?? '';
export const accepts = (rule, name) => !rule.accept || rule.accept.includes(extension(name));
const isIcon = (id) => SLUG.test(id) && !RESERVED.includes(id);
const isSettings = (parts) => parts.length <= 2 && ['site.yaml', 'config.yaml'].includes(fold(parts.at(-1)));
const within = (folder, rel) => fold(rel) === fold(folder) || fold(rel).startsWith(`${fold(folder)}/`);

const known = new WeakMap(); // store -> Map: id -> { key, time, areas }

async function areas(deps, id) {
  const config = (await deps.store.list(id)).find((e) => e.name === 'config.yaml');
  const key = `${config?.mtime} ${config?.size}`;
  if (!known.has(deps.store)) known.set(deps.store, new Map());
  const icons = known.get(deps.store);
  const old = icons.get(id);
  if (old?.key === key && Date.now() - old.time < KEEP) return old.areas;
  // No icon, or a config.yaml that cannot be read: then nothing is allowed.
  const found = areasOf(deps, id).catch(() => null);
  icons.set(id, { key, time: Date.now(), areas: found });
  return found;
}

// rest: path in the folder of the icon.
function ruleFor({ files, documents, texts, folders, pictures }, rest) {
  if (texts.some((t) => fold(t.file) === fold(rest))) return null; // through the routes for documents
  // write: false is for the folders themselves: they can be listed, but not moved or deleted.
  // "accept" of an area in "files" is only for choosing files. The generator says which ones it skips, and
  // a README.txt or a file that is there already must not get in the way of moving a folder.
  const found = [
    ...files.filter((a) => a.folder).map((a) => ({ folder: a.folder, accept: null })),
    ...documents.map((a) => ({ folder: a.folder, accept: DOCUMENTS })),
    ...folders.map((a) => ({ folder: a.folder, accept: a.images ? IMAGES : null })),
  ].filter((a) => within(a.folder, rest)).sort((a, b) => b.folder.length - a.folder.length)[0];
  if (found) return { accept: found.accept, write: fold(rest) !== fold(found.folder) };
  if (rest.includes('/')) return null;
  const accept = [...new Set([...pictures ? IMAGES : [], ...files.filter((a) => !a.folder).flatMap((a) => a.accept)])];
  return accept.includes(extension(rest)) ? { accept, write: true } : null;
}

// null, or { accept: string[] | null, write: boolean, limit?: number }
export async function policy(deps, rel) {
  if (rel === '') return { accept: IMAGES, write: false };
  const parts = rel.split('/');
  if (parts.some(hidden) || isSettings(parts)) return null;
  const [top, ...rest] = parts;
  if (top === 'icons') return { accept: IMAGES, write: rest.length > 0 };
  if (!rest.length && IMAGES.includes(extension(rel))) return { accept: IMAGES, write: true };
  if (!isIcon(top)) return null;
  const declared = await areas(deps, top);
  if (!declared) return null;
  return rest.length ? ruleFor(declared, rest.join('/')) : { accept: IMAGES, write: false };
}

// Old versions and deleted files. Only looks at the names, because the icon and even its module may be gone.
// Everything in there was changed with this panel. Directly in the folder of an icon only what can be there.
export function historyPolicy(rel) {
  const parts = rel.split('/');
  if (parts.some(hidden)) return false;
  if (rel === 'site.yaml' || rel === 'icons') return true;
  const [top] = parts;
  if (parts.length === 1) return IMAGES.includes(extension(rel)) || isIcon(top);
  if (top === 'icons') return true;
  if (!isIcon(top)) return false;
  return parts.length > 2 || parts[1] === 'config.yaml' || extension(rel) === '' || DOCUMENTS.includes(extension(rel));
}
