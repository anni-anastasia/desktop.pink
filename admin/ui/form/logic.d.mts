import type { Change, FieldInfo, Path, Problem, SectionInfo } from '../types';

export interface Placed { fields: Record<string, string[]>; top: string[] }
export function isMap(v: unknown): v is Record<string, unknown>;
export function same(a: unknown, b: unknown): boolean;
export function getAt(values: unknown, path: Path): unknown;
export function setAt<T>(values: T, path: Path, value: unknown): T;
export function applyChanges<T>(values: T, changes: Change[]): T;
export function changesBetween(before: unknown, after: unknown, options?: { wholeLists?: boolean }): Change[];
export function move<T>(list: T[], from: number, to: number): T[];
export function newEntry(of: FieldInfo): unknown;
export function entryTitle(entry: unknown, of?: FieldInfo): string;
export function keyOf(path: Path): string;
export function placeProblems(sections: SectionInfo[], problems: Problem[]): Placed;
export function hasProblem(placed: Placed, path: Path): boolean;
export function problemsBelow(problems: Problem[], start: Path): Problem[];
export function parseNumber(text: string): number | string | undefined;
