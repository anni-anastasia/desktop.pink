export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Cell { x: number; y: number }
export interface Rules { grid: number; walls: boolean }
export interface Game {
  size: number; walls: boolean; snake: Cell[]; dir: Dir; queue: Dir[];
  food: Cell | null; score: number; over: boolean;
}
export function newGame(rules: Rules, random?: () => number): Game;
export function turn(game: Game, dir: Dir): Game;
export function step(game: Game, random?: () => number): Game;
export function stepTime(speed: number): number;
