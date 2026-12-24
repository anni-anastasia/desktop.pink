import { useState } from 'react';
import { fileUrl } from '../form/Picture';
import type { FileEntry } from '../types';
import { extension, isImage } from './logic.mjs';

// The time is in the address, so that a replaced image is loaded again.
const thumbUrl = ({ path, mtime }: Pick<FileEntry, 'path' | 'mtime'>) => `/api/thumb?path=${encodeURIComponent(path)}&t=${mtime}`;

/** Small image of a file, or its type. */
export function Thumb({ entry }: { entry: FileEntry }) {
  const [broken, setBroken] = useState('');
  const url = thumbUrl(entry);
  if (entry.dir) return <span className="files-thumb" aria-hidden="true">▸</span>;
  if (!isImage(entry.name) || broken === url) return <span className="files-thumb files-type" aria-hidden="true">{extension(entry.name).slice(1, 5) || '▪'}</span>;
  return <span className="files-thumb"><img src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(url)} /></span>;
}

export { fileUrl };
