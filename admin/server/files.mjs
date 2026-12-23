// Writing and moving files so that nobody ever sees half of them.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const TEMPORARY = /^\.upload-[0-9a-f]{16}$/;

export const random = () => randomBytes(8).toString('hex');
export const temporary = (dir) => path.join(dir, `.upload-${random()}`);
export const discard = (file) => fs.rm(file, { recursive: true, force: true });

// write(handle) fills a new hidden file, which is removed again after an error.
export async function writeTemporary(dir, write, mode = 0o644) {
  const tmp = temporary(dir);
  try {
    const handle = await fs.open(tmp, 'wx', mode);
    try {
      await write(handle);
      await handle.chmod(mode); // the umask may be stricter
      await handle.sync();
    } finally {
      await handle.close();
    }
    return tmp;
  } catch (e) {
    await discard(tmp);
    throw e;
  }
}

export async function writeAtomic(file, data, mode) {
  const tmp = await writeTemporary(path.dirname(file), (handle) => handle.writeFile(data), mode);
  try {
    await fs.rename(tmp, file);
  } catch (e) {
    await discard(tmp);
    throw e;
  }
}

// Moves a file or folder, also to another file system. The source disappears only when the copy is complete.
export async function moveAny(from, to, rename = fs.rename) {
  try {
    return await rename(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
  }
  const tmp = temporary(path.dirname(to));
  try {
    await fs.cp(from, tmp, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, errorOnExist: true, force: false });
    await rename(tmp, to);
  } catch (e) {
    await discard(tmp);
    throw e;
  }
  const old = temporary(path.dirname(from));
  try {
    await rename(from, old);
  } catch (e) {
    await discard(to); // the source is still complete
    throw e;
  }
  await discard(old).catch(() => {}); // hidden, and removed at the next start
}

// Left over after a crash.
export async function removeTemporary(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name);
    if (TEMPORARY.test(e.name)) await discard(file);
    else if (e.isDirectory() && !e.name.startsWith('.')) await removeTemporary(file);
  }
}
