import type { IconEntry } from '../../types';

export type State = IconEntry['state'];
interface Item { id: string; state: State }
interface Box { left: number; right: number; top: number; bottom: number }
export const STATES: State[];
export function place<T extends Item>(items: T[], id: string, state: State, index?: number): T[];
export function step<T extends Item>(items: T[], id: string, by: number): T[];
export function position(items: Item[], id: string): { index: number; count: number };
export function lists(items: Item[]): { desktop: string[]; hidden: string[] };
export function sameOrder(a: Item[], b: Item[]): boolean;
export function merge<T extends Item>(draft: T[], fresh: T[]): T[];
export function indexAt(boxes: Box[], x: number, y: number): number;
export function slug(text: string): string;
export function freeName(name: string, used: string[]): string;
