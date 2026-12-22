// Must match the result of generator/content.mjs.
export type Icon = { path: string } | { img: string } | { text: string };

export interface AppEntry {
  id: string;
  kind: 'page' | 'projects' | 'socials' | 'blog' | 'link';
  label: string;
  title: string;
  icon: Icon;
  url?: string;
  html?: string;
  width?: number;
  height?: number;
}

export interface PostMeta { slug: string; title: string; date: string; tags: string[]; description: string }
export interface Post { slug: string; title: string; date: string; tags: string[]; html: string }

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
  socials: { name: string; url: string; label: string; icon: Icon | null }[];
  projects: { name: string; url: string | null; description: string; tags: string[]; icon: Icon | null }[];
  posts: PostMeta[];
}

export interface Boot { site: Site; post?: Post; notFound?: boolean }
