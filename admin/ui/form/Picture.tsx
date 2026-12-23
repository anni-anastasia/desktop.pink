import { useState } from 'react';
import { Glyph } from '../ui';

export const fileUrl = (path: string) => `/api/file?path=${encodeURIComponent(path)}`;

/** A small preview of an image in configs/. */
export function Picture({ path }: { path: string }) {
  const [broken, setBroken] = useState('');
  return broken === path ? <Glyph icon={{ text: '?' }} /> : <img src={fileUrl(path)} alt="" onError={() => setBroken(path)} />;
}
