import type { ComponentType } from 'react';
import type { Lang } from '../types';

export interface Page {
  path: string;
  label: Record<Lang, string>;
  group: 'main' | 'content' | 'system';
  order: number;
  icon: string;
  /** Not in the navigation. The page with this path is marked there instead. */
  under?: string;
  component: ComponentType<{ rest: string[] }>;
}

/** Loads all pages. One that cannot be loaded is left out and does not stop the others. */
export async function loadPages(): Promise<Page[]> {
  const found: Record<string, () => Promise<unknown>> = {
    ...import.meta.glob('../pages/*/page.tsx'),
    ...(import.meta.env.DEV ? import.meta.glob('../dev/*/page.tsx') : {}),
  };
  const results = await Promise.allSettled(Object.values(found).map((load) => load() as Promise<{ default: Page }>));
  return results.flatMap((r, i) => {
    if (r.status === 'fulfilled' && r.value.default?.path) return [r.value.default];
    console.error(Object.keys(found)[i], r.status === 'rejected' ? r.reason : 'has no description');
    return [];
  }).sort((a, b) => a.order - b.order);
}
