import type { EditorState, TransactionSpec } from '@codemirror/state';

export function toggleMark(state: EditorState, mark: string): TransactionSpec;
export function headingLevel(state: EditorState): number;
export function setHeading(state: EditorState, level: number): TransactionSpec;
export function toggleList(state: EditorState, kind: 'bullet' | 'number' | 'task'): TransactionSpec;
export function toggleQuote(state: EditorState): TransactionSpec;
export function insertLink(state: EditorState, label: string): TransactionSpec;
export function insertBlock(state: EditorState, text: string, select?: [number, number]): TransactionSpec;
export function insertCode(state: EditorState): TransactionSpec;
export function difference(before: string, after: string): { from: number; to: number; insert: string };
export function slugOf(title: string): string;
