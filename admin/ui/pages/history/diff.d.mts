export interface Line { kind: 'same' | 'add' | 'remove'; text: string }
export interface Gap { kind: 'gap'; count: number }
export function compare(before: string, after: string): Line[];
export function shorten(lines: Line[], around?: number): (Line | Gap)[];
