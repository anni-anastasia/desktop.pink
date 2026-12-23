import { baseName } from '@kit';

export interface Picture { path: string; thumb: string; src: string; width: number; height: number; original?: string }

/** File name without extension. */
export const caption = (p: Picture) => baseName(p.path).replace(/\.[^.]+$/, '');
