// Which paths the file routes may touch. A first version with fixed rules: modules will declare their folders later.
import { hidden, SLUG } from '../../generator/modules.mjs';
import { fold } from './paths.mjs';

const IMAGES = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg'];
const FOLDERS = {
  files: null, // everything
  filesystem: null,
  posts: [...IMAGES, '.mp4', '.webm', '.mp3', '.ogg', '.pdf', '.txt', '.zip', '.md'],
};
const NOT_AN_ICON = ['icons', 'assets', 'media', 'error'];

export const extension = (name) => /\.[^./]+$/.exec(name)?.[0].toLowerCase() ?? '';
export const accepts = (rule, name) => !rule.accept || rule.accept.includes(extension(name));
const isIcon = (id) => SLUG.test(id) && !NOT_AN_ICON.includes(id);

// Only looks at the names, so it also works for something that has been deleted.
// write: false is for the folders themselves: they can be listed, but not moved or deleted.
function rule(rel) {
  if (rel === '') return { accept: IMAGES, write: false };
  const parts = rel.split('/');
  if (parts.some(hidden)) return null;
  if (parts.length <= 2 && ['site.yaml', 'config.yaml'].includes(fold(parts.at(-1)))) return null;
  const image = IMAGES.includes(extension(rel));
  const [top, folder] = parts;
  if (top === 'icons') return { accept: IMAGES, write: parts.length > 1 };
  if (parts.length === 1) return image ? { accept: IMAGES, write: true } : isIcon(top) ? { accept: IMAGES, write: false } : null;
  if (!isIcon(top)) return null;
  if (Object.hasOwn(FOLDERS, folder)) return { accept: FOLDERS[folder], write: parts.length > 2 };
  return parts.length === 2 && image ? { accept: IMAGES, write: true } : null; // next to content.md
}

// null, or { accept: string[] | null, write: boolean, limit?: number }
export async function policy({ store }, rel) {
  const found = rule(rel);
  const [top, ...rest] = rel.split('/');
  if (!found || !isIcon(top)) return found;
  const names = (await store.list(top)).map((e) => e.name);
  if (!names.includes('config.yaml')) return null;
  return rest.length === 1 && !Object.hasOwn(FOLDERS, rest[0]) && !names.includes('content.md') ? null : found;
}

// Old versions: also settings, texts of windows, and icons that do not exist any more.
export function historyPolicy(rel) {
  return rule(rel) !== null || rel === 'site.yaml' || (/^[^/]+\/(config\.yaml|[^/]+\.md)$/.test(rel) && isIcon(rel.split('/')[0]) && !rel.split('/').some(hidden));
}
