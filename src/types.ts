// Must match the result of generator/content.mjs.
export type Icon = { path: string } | { img: string } | { text: string };

export interface Route { path: string; title: string; windowTitle?: string }

export interface AppEntry {
  id: string; // folder in configs/, also the address
  module: string; // folder in modules/
  label: string;
  title: string;
  icon: Icon;
  url?: string; // opens a website instead of a window
  hidden?: boolean; // active, but without an icon on the desktop and in the start menu
  width: number;
  height: number;
  x?: number;
  y?: number;
  subWindow?: { width: number; height: number; x: number; y: number };
  strings: Record<string, string>;
  settings: unknown;
  data: unknown;
  routes: Route[];
}

export interface Stars {
  type: 'stars';
  density: number;
  speed: number;
  pixelSize: number;
  shootingStars: boolean;
  nebula: number[][];
  tones: string[][];
}
export type Background = Stars | { type: 'image'; src: string; tile: boolean } | { type: 'color' };

export interface Site {
  title: string;
  url: string;
  base: string;
  lang: string;
  description: string;
  background: Background;
  strings: Record<string, string>;
  dontClick: string[];
  startWindows: string[];
  apps: AppEntry[];
}

export interface Boot { site: Site; page?: { id: string; data: unknown }; notFound?: boolean }

/** What view.tsx and tray.tsx of a module receive. S: settings, D: data from load(), R: data of a sub-window. */
export interface ModuleProps<S = unknown, D = unknown, R = unknown> {
  app: AppEntry;
  site: Site;
  settings: S;
  data: D;
  strings: Record<string, string>;
  /** Set in a sub-window, for example a blog post. */
  route: (Route & { data: R }) | null;
  /** False while the window is minimized, in the background, or the tab is hidden. Pause games and timers then. */
  active: boolean;
  /** Opens a window: "blog" or "blog/hello-world". */
  open: (id: string) => void;
  /** Closes this window. */
  close: () => void;
  /** Shows a short message. */
  toast: (text: string) => void;
  /** Remembers values in the browser of the visitor, separately for every icon. */
  storage: Storage;
}
export interface Storage {
  get: <T>(key: string, fallback: T) => T;
  set: (key: string, value: unknown) => void;
}
