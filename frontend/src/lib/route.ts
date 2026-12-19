import type { Checkpoint, LevelNumber, Route } from "../api/types";

const LETTERS = ["A", "B", "C", "D", "E"];

export function routeLetter(index: number): string {
  return LETTERS[index] ?? String(index + 1);
}

/** Road miles each checkpoint stands for: from the midpoint before it to the midpoint after it. */
export function ownedMiles(checkpoints: Checkpoint[]): number[] {
  return checkpoints.map((checkpoint, i) => {
    const before = checkpoints[i - 1]?.mile ?? checkpoint.mile;
    const after = checkpoints[i + 1]?.mile ?? checkpoint.mile;
    return (after - before) / 2;
  });
}

export interface RibbonCell {
  level: LevelNumber | null;
  miles: number;
}

/** The route as consecutive stretches of one risk level, for drawing the risk ribbon. */
export function ribbonCells(route: Route): RibbonCell[] {
  const miles = ownedMiles(route.checkpoints);
  const cells: RibbonCell[] = [];
  route.checkpoints.forEach((checkpoint, i) => {
    const last = cells[cells.length - 1];
    if (last && last.level === checkpoint.level) last.miles += miles[i]!;
    else cells.push({ level: checkpoint.level, miles: miles[i]! });
  });
  return cells;
}
