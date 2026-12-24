import type { Folder } from './files.mjs';

export interface Session {
  root: Folder; user: string; host: string; lang: string; help: string; history: string[];
  home: string; cwd: string; oldCwd: string; code: number;
}
export interface Chunk { text: string; err: boolean }
export interface Result { session: Session; output: Chunk[]; clear: boolean; exit: boolean; open: string[] }
export function newSession(root: Folder, options: { user: string; host: string; lang?: string; help?: string; history?: string[] }): Session;
export function run(session: Session, line: string): Result;
export function complete(session: Session, before: string): { before: string; options: string[] };
export function shortPath(session: Session): string;
