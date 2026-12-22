// Window manager: pure state, no DOM access except localStorage.
import type { Site } from './types';

// Window ids: the id of an app, "post:<slug>" or "error".
export interface Rect { x: number; y: number; w: number; h: number }
export interface Win extends Rect { id: string; z: number; min: boolean; max: boolean }

export type Action =
  | { type: 'open' | 'close' | 'focus' | 'minimize' | 'toggleMax'; id: string }
  | { type: 'rect'; id: string; rect: Partial<Rect> }
  | { type: 'history'; id: string | null; back: boolean };

const DEFAULTS: Record<string, Rect> = {
  projects: { x: 470, y: 160, w: 510, h: 370 },
  socials: { x: 230, y: 300, w: 400, h: 280 },
  blog: { x: 200, y: 90, w: 580, h: 400 },
  post: { x: 260, y: 40, w: 700, h: 560 },
  error: { x: 320, y: 180, w: 400, h: 230 },
};

const kind = (id: string) => (id.startsWith('post:') ? 'post' : id);
export const slugOf = (id: string) => (id.startsWith('post:') ? id.slice(5) : null);

/* ---------- Remember positions ---------- */

const storeKey = (site: Site) => `desktop.pink:${site.base}/windows`;

function saved(site: Site): Record<string, Rect> {
  try {
    return JSON.parse(localStorage.getItem(storeKey(site)) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export function persist(site: Site, wins: Win[]) {
  try {
    const all = saved(site);
    for (const { id, x, y, w, h } of wins) if (id !== 'error') all[kind(id)] = { x, y, w, h };
    localStorage.setItem(storeKey(site), JSON.stringify(all));
  } catch {
    // Storage full or blocked: positions are simply not remembered.
  }
}

/* ---------- Addresses ---------- */

export function pathFor(site: Site, win: Win | undefined): string {
  const slug = win && slugOf(win.id);
  if (slug) return `${site.base}/blog/${slug}`;
  return win && win.id !== 'error' ? `${site.base}/${win.id}` : `${site.base}/`;
}

export function windowFor(site: Site, pathname: string): string | null {
  const path = pathname.slice(site.base.length).replace(/^\/|\/$/g, '');
  const slug = path.match(/^blog\/([^/]+)$/)?.[1];
  if (slug) return site.posts.some((p) => p.slug === slug) ? `post:${slug}` : null;
  return site.apps.some((a) => a.id === path && a.kind !== 'link') ? path : null;
}

/* ---------- State ---------- */

export function focused(wins: Win[]): Win | undefined {
  return wins.filter((w) => !w.min).sort((a, b) => b.z - a.z)[0];
}

function initialRect(site: Site, wins: Win[], id: string): Rect {
  const k = kind(id);
  const s = saved(site)[k];
  const index = site.apps.findIndex((a) => a.id === id);
  const app = site.apps[index];
  const rect = s && [s.x, s.y, s.w, s.h].every(Number.isFinite)
    ? s
    : DEFAULTS[k] ?? { x: 130 + (index % 6) * 56, y: 52 + (index % 6) * 40, w: app?.width ?? 440, h: app?.height ?? 330 };
  // Several posts open with an offset, so that they do not cover each other.
  const same = wins.filter((w) => kind(w.id) === k).length;
  return { ...rect, x: rect.x + same * 28, y: rect.y + same * 28 };
}

export const createReducer = (site: Site) => {
  const open = (wins: Win[], id: string): Win[] => {
    const z = Math.max(0, ...wins.map((w) => w.z)) + 1;
    if (wins.some((w) => w.id === id)) return wins.map((w) => (w.id === id ? { ...w, z, min: false } : w));
    return [...wins, { ...initialRect(site, wins, id), id, z, min: false, max: false }];
  };

  return (wins: Win[], a: Action): Win[] => {
    switch (a.type) {
      case 'open':
        return open(wins, a.id);
      case 'focus':
        return focused(wins)?.id === a.id ? wins : open(wins, a.id);
      case 'close':
        return wins.filter((w) => w.id !== a.id);
      case 'minimize':
        return wins.map((w) => (w.id === a.id ? { ...w, min: true } : w));
      case 'toggleMax':
        return wins.map((w) => (w.id === a.id ? { ...w, max: !w.max } : w));
      case 'rect':
        return wins.map((w) => (w.id === a.id ? { ...w, ...a.rect } : w));
      case 'history': {
        // "Back" closes the top window and shows the one before, "forward" only opens.
        const top = a.back ? focused(wins) : undefined;
        const rest = wins.filter((w) => w.id === a.id || w.id !== top?.id);
        return a.id ? open(rest, a.id) : rest;
      }
    }
  };
};
