// The only place that turns a path of a request into a file. Everything in the store goes through locate().
import fs from 'node:fs/promises';
import path from 'node:path';
import { ApiError } from './errors.mjs';

const bad = (message) => new ApiError(400, 'bad_path', message);

// The same name for macOS and Windows: "É.jpg" and "é.jpg", in both Unicode forms.
export const fold = (name) => name.normalize('NFC').toLowerCase().normalize('NFC');

// Returns the parts of a path. "internal" also allows names that start with "_", never those with ".".
export function checkPath(rel, { internal = false } = {}) {
  if (typeof rel !== 'string' || !rel) throw bad('A path is missing');
  if (!rel.isWellFormed() || /[\0-\x1f\x7f-\x9f\\]/.test(rel)) throw bad('The path contains characters that are not allowed');
  if (rel.startsWith('/') || /^[a-z]:/i.test(rel)) throw bad('The path must be relative');
  if (Buffer.byteLength(rel) > 900) throw bad('The path is too long');
  const parts = rel.split('/');
  for (const name of parts) {
    if (!name) throw bad('The path has an empty part');
    if (name.startsWith('.') || name.endsWith('~') || (!internal && name.startsWith('_'))) throw bad('Hidden names are not allowed');
    if (Buffer.byteLength(name) > 255) throw bad('A name is too long');
  }
  return parts;
}

const lstat = (file) => fs.lstat(file).catch((e) => {
  if (e.code === 'ENOENT') return null;
  throw e;
});

// Finds a path without following links. root itself may be a link.
// { rel, file, stat, base, missing, twin, blocked }
//   stat     null if it does not exist under exactly this name
//   base     the deepest folder that exists, missing: names of the folders to create in it
//   twin     path that differs only in upper/lower case or Unicode form. On macOS it is the same file
//   blocked  a file is where a folder should be
export async function locate(root, rel, options) {
  const parts = checkPath(rel, options);
  const file = path.join(root, ...parts);
  let base = root;
  for (const [i, name] of parts.entries()) {
    const result = { rel, file, stat: null, base, missing: parts.slice(i, -1), twin: null, blocked: false };
    const names = await fs.readdir(base);
    const here = path.join(base, name);
    if (!names.includes(name)) {
      const twin = names.find((n) => fold(n) === fold(name)) ?? (await lstat(here) ? name : null);
      if (twin !== null) result.twin = [...parts.slice(0, i), twin, ...parts.slice(i + 1)].join('/');
      return result;
    }
    const stat = await lstat(here);
    if (!stat) return result;
    if (stat.isSymbolicLink()) throw bad('Links are not allowed');
    if (i === parts.length - 1) return { ...result, stat };
    if (!stat.isDirectory()) return { ...result, blocked: true };
    base = here;
  }
}

// Is a the same as b, or a folder above it?
export const contains = (a, b) => fold(b) === fold(a) || fold(b).startsWith(`${fold(a)}/`);
