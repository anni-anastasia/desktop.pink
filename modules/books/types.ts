// Must match the files module.mjs writes.
export interface Entry { path: string; title: string; author: string; cover: string | null; book: string }
export interface TocEntry { title: string; level: number; chapter: number; id: string | null }
export interface Book {
  path: string;
  title: string;
  author: string;
  language: string | null;
  toc: TocEntry[];
  chapters: { title: string; url: string; size: number }[];
}
export interface Chapter { chapter: number; html: string }

/** Remembered for every book. "ratio" is the scroll position inside the chapter, from 0 to 1. */
export interface Position { chapter: number; ratio: number; percent: number }
export const START: Position = { chapter: 0, ratio: 0, percent: 0 };
