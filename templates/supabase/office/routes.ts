import PF from "pathfinding";
import { CATALOG } from "./catalog.ts";
import { beside, FLOOR, GLASS, isOpen, roomAt, WALLS, type Item, type Point, type Walk } from "./world.ts";

// Ways through the office: a grid of what's in the way, and PathFinding.js to find a path over it.

// PathFinding.js 0.4.18 sets this in `smoothenPath` and never declares it, which a module doesn't allow.
Object.assign(globalThis, { lastValidCoord: undefined });

const CELL = 0.25;
/** Half a person, so nobody's elbow goes through a wall. */
const ELBOW = 0.17;
const [WIDE, DEEP] = [Math.round(FLOOR.w / CELL), Math.round(FLOOR.d / CELL)];

export type Seat = { at: Point; facing: number; item: Item };
/** Every place to sit, and the way it faces. */
export const seatsOf = (items: Item[]): Seat[] =>
  items.flatMap((item) => (CATALOG[item.kind]?.seats ?? []).map(([x, z, degrees]) => ({ at: beside(item, [x, z]), facing: (degrees * Math.PI) / 180 + (item.r * Math.PI) / 2, item }))).filter(({ at }) => isOpen(at));

export type Ground = boolean[][];
export function groundOf(items: Item[]): Ground {
  // Off the floor, and a step from its edge.
  const blocked: Ground = Array.from({ length: DEEP }, (_, row) => Array.from({ length: WIDE }, (_, column) => !isOpen([(column + 0.5) * CELL, (row + 0.5) * CELL])));
  const block = (left: number, top: number, right: number, bottom: number) => {
    for (let row = Math.max(0, Math.floor(top / CELL)); row <= Math.min(DEEP - 1, Math.ceil(bottom / CELL) - 1); row++)
      for (let column = Math.max(0, Math.floor(left / CELL)); column <= Math.min(WIDE - 1, Math.ceil(right / CELL) - 1); column++) blocked[row]![column] = true;
  };
  block(0, 0, FLOOR.w, 0.2), block(0, 0, 0.2, FLOOR.d), block(FLOOR.w - 0.2, 0, FLOOR.w, FLOOR.d), block(0, FLOOR.d - 0.2, FLOOR.w, FLOOR.d);
  // Along each wall, a little at a time: some of the glass is at an angle.
  for (const [x1, z1, x2, z2] of [...GLASS, ...WALLS]) {
    const steps = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 0.1);
    for (let i = 0; i <= steps; i++) {
      const [x, z] = [x1 + ((x2 - x1) * i) / steps, z1 + ((z2 - z1) * i) / steps];
      block(x - ELBOW, z - ELBOW, x + ELBOW, z + ELBOW);
    }
  }
  for (const { kind, x, z, r } of items) {
    const found = CATALOG[kind];
    if (!found || found.flat) continue;
    const [w, d] = r % 2 ? [found.size[1], found.size[0]] : found.size;
    block(x - w / 2 - ELBOW / 2, z - d / 2 - ELBOW / 2, x + w / 2 + ELBOW / 2, z + d / 2 + ELBOW / 2);
  }
  return blocked;
}

const cellOf = ([x, z]: Point): [number, number] => [Math.min(WIDE - 1, Math.max(0, Math.floor(x / CELL))), Math.min(DEEP - 1, Math.max(0, Math.floor(z / CELL)))];
export const isFree = (ground: Ground, at: Point): boolean => {
  const [column, row] = cellOf(at);
  return !ground[row]![column];
};

/** The nearest place to stand. */
export function standNear(ground: Ground, [x, z]: Point): Point | null {
  if (isFree(ground, [x, z])) return [x, z];
  for (let far = CELL; far < 4; far += CELL)
    for (let turn = 0; turn < 24; turn++) {
      const at: Point = [x + Math.cos((turn * Math.PI) / 12) * far, z + Math.sin((turn * Math.PI) / 12) * far];
      if (at[0] > 0 && at[1] > 0 && at[0] < FLOOR.w && at[1] < FLOOR.d && isFree(ground, at)) return at;
    }
  return null;
}

/** Somewhere to stand by a point, in reach of it and out of everyone else's way: `others` is where they are. */
export function standBy(ground: Ground, at: Point, others: Point[]): Point | null {
  const room = roomAt(at);
  for (const far of [0.85, 1.15, 1.5])
    // To the left and right as the screen has it first, so nobody hides behind anybody.
    for (const turn of [7, 3, 0, 2, 6, 4, 1, 5]) {
      const spot: Point = [at[0] + Math.cos((turn * Math.PI) / 4) * far, at[1] + Math.sin((turn * Math.PI) / 4) * far];
      if (spot[0] > 0 && spot[1] > 0 && spot[0] < FLOOR.w && spot[1] < FLOOR.d && roomAt(spot) === room && isFree(ground, spot) && !others.some((one) => Math.hypot(one[0] - spot[0], one[1] - spot[1]) < 0.6)) return spot;
    }
  return standNear(ground, at);
}

/** The way from one place to another, or null when there's none. With a seat, it ends in it. */
export function wayTo(ground: Ground, from: Point, to: Point, seat?: Seat): Pick<Walk, "path" | "sit"> | null {
  const [start, end] = [standNear(ground, from), standNear(ground, to)];
  if (!start || !end) return null;
  const grid = new PF.Grid(ground.map((row) => row.map((blocked) => (blocked ? 1 : 0))));
  const finder = new PF.AStarFinder({ diagonalMovement: PF.DiagonalMovement.OnlyWhenNoObstacles });
  const found = finder.findPath(...cellOf(start), ...cellOf(end), grid.clone());
  if (found.length === 0) return null;
  const middle = (found.length > 2 ? PF.Util.smoothenPath(grid, found) : found).slice(1, -1).map(([column, row]): Point => [(column! + 0.5) * CELL, (row! + 0.5) * CELL]);
  const path: Point[] = [from, ...middle, end, ...(seat ? [seat.at] : [])];
  return path.length > 40 ? null : { path, ...(seat ? { sit: seat.facing } : {}) };
}

/** As far as a held key goes before something's in the way, sliding along it. */
export function straight(ground: Ground, from: Point, [dx, dz]: Point): Point[] {
  // Out of the chair first: a seat is in the way of everyone but whoever's in it.
  const up = isFree(ground, from) ? null : standNear(ground, from);
  if (up) return [from, up];
  const walk = (x: number, z: number, most: number): Point => {
    let at = from;
    for (let far = 0.1; far <= most; far += 0.1) {
      const next: Point = [from[0] + x * far, from[1] + z * far];
      if (!isFree(ground, next)) break;
      at = next;
    }
    return at;
  };
  const moved = (to: Point) => Math.hypot(to[0] - from[0], to[1] - from[1]) > 0.05;
  const ahead = walk(dx, dz, 6);
  if (moved(ahead)) return [from, ahead];
  for (const slide of [walk(Math.sign(dx), 0, 0.7), walk(0, Math.sign(dz), 0.7)]) if (moved(slide)) return [from, slide];
  return [from];
}
