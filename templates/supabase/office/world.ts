// The office as data, and the sums both the page and the server do on it. Nothing here draws.

export const FLOOR = { w: 28, d: 19 };
/** How fast people walk, in floor units a second. */
export const SPEED = 3.2;

export type Point = [x: number, z: number];
/** Where someone is going: the server says when they set off, so everyone sees the same walk. `sit` is the way they face once there. */
export type Walk = { path: Point[]; at: number; sit?: number };
/** A piece of furniture: `kind` is in the catalog, `r` is quarter turns, `owner` is whose desk it is. */
export type Item = { id: string; kind: string; x: number; z: number; r: number; owner?: string };

export type Zone = { id: string; name: string; at: [x: number, z: number, w: number, d: number]; room?: boolean; color: string };
/** Meeting rooms keep their sound in. The rest are open floor, with a rug and a name. */
export const ZONES: Zone[] = [
  { id: "maple", name: "Maple", at: [0, 0, 6, 5], room: true, color: "#e9b872" },
  { id: "cedar", name: "Cedar", at: [6, 0, 6, 5], room: true, color: "#8fb996" },
  { id: "booth", name: "Focus booth", at: [12, 0, 3, 3], room: true, color: "#a9b4d8" },
  { id: "kitchen", name: "Kitchen", at: [21.5, 0, 6.5, 5], color: "#f0c9a0" },
  { id: "workshop", name: "Agents' workshop", at: [20.5, 6.6, 7, 4.8], color: "#c3c7ea" },
  { id: "lounge", name: "Lounge", at: [20.5, 12.8, 7, 5.6], color: "#eebba6" },
];

/** Glass between the rooms and the floor. A gap is a door. */
export const GLASS: [x1: number, z1: number, x2: number, z2: number][] = [
  [6, 0, 6, 5], [12, 0, 12, 5], [15, 0, 15, 3],
  [0, 5, 2.2, 5], [3.8, 5, 8.2, 5], [9.8, 5, 12, 5],
  [12, 3, 12.7, 3], [14.1, 3, 15, 3],
];

/** Whether someone is in a seat: walks are rounded on their way through the server, so near is the same. */
export const isTaken = (seat: Point, walks: Walk[]): boolean =>
  walks.some(({ path, sit }) => sit !== undefined && Math.hypot(path.at(-1)![0] - seat[0], path.at(-1)![1] - seat[1]) < 0.1);

/** The room a point is in, or null out on the floor. */
export const roomAt = ([x, z]: Point): string | null =>
  ZONES.find(({ room, at: [left, top, w, d] }) => room && x > left && x < left + w && z > top && z < top + d)?.id ?? null;

const lengthOf = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Where someone is on their walk, which way they face, and whether they're still going. */
export function placeOf(walk: Walk, now: number): { at: Point; facing: number | null; moving: boolean } {
  let left = (Math.max(0, now - walk.at) / 1000) * SPEED;
  let facing: number | null = null;
  for (let i = 1; i < walk.path.length; i++) {
    const [from, to] = [walk.path[i - 1]!, walk.path[i]!];
    const length = lengthOf(from, to);
    if (length > 0.001) facing = Math.atan2(to[0] - from[0], to[1] - from[1]);
    if (left < length) return { at: [from[0] + ((to[0] - from[0]) * left) / length, from[1] + ((to[1] - from[1]) * left) / length], facing, moving: true };
    left -= length;
  }
  return { at: walk.path.at(-1)!, facing: walk.sit ?? facing, moving: false };
}

/** Who's within earshot: the same room, or near each other on the open floor. Leaving takes a step more than arriving, so a call doesn't flicker at the edge. */
export const NEAR = 2.6;
export function together(a: Point, b: Point, already = false): boolean {
  const [roomA, roomB] = [roomAt(a), roomAt(b)];
  if (roomA !== null || roomB !== null) return roomA === roomB;
  return lengthOf(a, b) < (already ? NEAR + 0.9 : NEAR);
}

const HALF = Math.PI / 2;
/** A point beside an item, turned as the item is. */
export function beside(item: Pick<Item, "x" | "z" | "r">, [dx, dz]: Point): Point {
  const [cos, sin] = [Math.cos(item.r * HALF), Math.sin(item.r * HALF)];
  return [item.x + dx * cos + dz * sin, item.z - dx * sin + dz * cos];
}

/** The office as it opens the first time. Admins move it around from there. */
export function firstLayout(): Item[] {
  const items: Item[] = [];
  const put = (kind: string, x: number, z: number, r = 0) => void items.push({ id: `${kind}-${items.length}`, kind, x, z, r });

  // Four team tables of eight desks, facing each other in pairs.
  for (const [cx, cz] of [[5.2, 8.9], [14.2, 8.9], [5.2, 14.9], [14.2, 14.9]] as const)
    for (let i = 0; i < 4; i++) {
      put("desk", cx - 2.4 + i * 1.6, cz - 0.62, 2);
      put("desk", cx - 2.4 + i * 1.6, cz + 0.62, 0);
    }
  for (const z of [8.9, 14.9]) for (const x of [1, 9.7, 18.6]) put(x === 9.7 ? "plant" : "lamp", x, z);
  for (const x of [3.2, 7.2, 12.2, 16.2]) put("lowplant", x, 11.9);
  put("bookcase", 0.45, 7.2, 1);
  put("bookcase", 0.45, 11.9, 1);
  put("bookcase", 0.45, 17.4, 1);

  // The rooms.
  put("meeting", 3, 2.5);
  put("screen", 3, 0.3);
  put("plant", 0.6, 0.6);
  put("meeting", 9, 2.5);
  put("screen", 9, 0.3);
  put("plant", 11.4, 0.6);
  put("armchair", 13.5, 1.1);
  put("plant", 14.5, 0.55);

  // The kitchen, along the back wall.
  put("fridge", 22.2, 0.55);
  put("counter", 23.3, 0.5);
  put("coffee", 24.3, 0.5);
  put("sink", 25.3, 0.5);
  put("counter", 26.3, 0.5);
  put("cafe", 23.6, 3.1);
  put("cafe", 26.2, 3.1);
  put("plant", 27.4, 0.6);

  // The agents' benches.
  for (let i = 0; i < 4; i++) {
    put("bench", 21.6 + i * 1.6, 8.0, 2);
    put("bench", 21.6 + i * 1.6, 9.9, 0);
  }

  // The lounge.
  put("sofa", 24, 17.6, 2);
  put("sofa", 21.4, 15.4, 1);
  put("coffeetable", 24, 15.6);
  put("armchair", 26.6, 15.6, 3);
  put("tv", 24, 13.3);
  put("lamp", 21.3, 17.6);
  put("plant", 27.3, 17.9);
  put("plant", 20.3, 11.9);
  return items;
}
