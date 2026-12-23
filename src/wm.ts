// Window manager: pure state, no DOM access except localStorage.
import type { Site } from './types';

// Window ids: the id of an app ("blog"), a sub-window ("blog/hello-world") or "error".
export interface Rect { x: number; y: number; w: number; h: number }
export interface Win extends Rect { id: string; z: number; min: boolean; max: boolean }

export type Action =
  | { type: 'open' | 'close' | 'focus' | 'minimize' | 'toggleMax'; id: string }
  | { type: 'rect'; id: string; rect: Partial<Rect> }
  | { type: 'history'; id: string | null; back: boolean };

const ERROR: Rect = { x: 320, y: 180, w: 400, h: 230 };

export const split = (id: string): [app: string, sub: string | null] => {
  const i = id.indexOf('/');
  return i < 0 ? [id, null] : [id.slice(0, i), id.slice(i + 1)];
};
// All sub-windows of an app share one remembered position.
const kind = (id: string) => (split(id)[1] ? `${split(id)[0]}/*` : id);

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
  return win && win.id !== 'error' ? `${site.base}/${win.id}` : `${site.base}/`;
}

export function windowFor(site: Site, pathname: string): string | null {
  const path = pathname.slice(site.base.length).replace(/^\/|\/$/g, '');
  const [id, sub] = split(path);
  const app = site.apps.find((a) => a.id === id && !a.url);
  return app && (!sub || app.routes.some((r) => r.path === sub)) ? path : null;
}

/* ---------- State ---------- */

export function focused(wins: Win[]): Win | undefined {
  return wins.filter((w) => !w.min).sort((a, b) => b.z - a.z)[0];
}

function initialRect(site: Site, wins: Win[], id: string): Rect {
  const k = kind(id);
  const s = saved(site)[k];
  const [appId, sub] = split(id);
  const index = site.apps.findIndex((a) => a.id === appId);
  const app = site.apps[index];
  const size = (sub && app?.subWindow) || app;
  const rect = s && [s.x, s.y, s.w, s.h].every(Number.isFinite)
    ? s
    : size
      ? { x: size.x ?? 215 + (index % 6) * 48, y: size.y ?? 52 + (index % 6) * 40, w: size.width, h: size.height }
      : ERROR;
  // Several sub-windows open with an offset, so that they do not cover each other.
  const same = wins.filter((w) => kind(w.id) === k).length;
  const x = rect.x + same * 28;
  const y = rect.y + same * 28;
  if (s) return { ...rect, x, y };
  // The first position is completely visible, if the screen is large enough. 54 is the taskbar.
  return { ...rect, x: Math.max(8, Math.min(x, innerWidth - rect.w - 8)), y: Math.max(8, Math.min(y, innerHeight - 54 - rect.h - 8)) };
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
