/** A file in filesystem.json: "text" for texts, "url" for pictures and other media. */
export interface Entry { path: string; size: number; mtime: number; text?: string; url?: string }
export interface File { size: number; mtime: number; text?: string; url?: string }
export interface Folder { children: Map<string, File | Folder>; mtime: number }
export function buildTree(entries: Entry[]): Folder;
export function lookup(session: { root: Folder; cwd: string }, path: string): File | Folder | null;
