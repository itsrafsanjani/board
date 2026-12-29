// The office as data, and the sums both the page and the server do on it. Nothing here draws.

/** The box the floor fits in. */
export const FLOOR = { w: 32, d: 19.8 };
/** Which plan the furniture and people were last put on. A new one starts afresh, and leaves what was kept for the last. */
export const PLAN = "2";
/** How fast people walk, in floor units a second. */
export const SPEED = 3.2;

export type Point = [x: number, z: number];
/** Where someone is going: the server says when they set off, so everyone sees the same walk. `sit` is the way they face once there. */
export type Walk = { path: Point[]; at: number; sit?: number };
/** A piece of furniture: `kind` is in the catalog, `r` is quarter turns, `owner` is whose desk it is. */
export type Item = { id: string; kind: string; x: number; z: number; r: number; owner?: string };

type Box = [x: number, z: number, w: number, d: number];
/** The floor itself, in the pieces that make it up. Between them is sky. */
export const FLOORS: Box[] = [[0, 0, 10.95, 19.8], [10.95, 0, 15.95, 13.3], [26.9, 0, 5.1, 9.6]];

export type Zone = { id: string; name: string; at: Box; room?: boolean; closed?: boolean; floor: "turf" | "carpet" | "tile"; sign: Point };
/** Rooms keep their sound in. Closed ones are there to see, and nobody goes in. The rest are open floor with a name. */
export const ZONES: Zone[] = [
  { id: "playground", name: "Playground", at: [0, 0, 9.5, 5.2], floor: "turf", sign: [5.1, 4.2] },
  { id: "support", name: "Support & Marketing", at: [10.3, 0.1, 15.2, 4.75], floor: "carpet", sign: [12.6, 5.2] },
  { id: "conference", name: "Conference room", at: [26.9, 0, 5.1, 5.2], room: true, floor: "carpet", sign: [22.3, 5.2] },
  { id: "ceo", name: "CEO", at: [0, 5.2, 4.7, 4], closed: true, floor: "carpet", sign: [0.75, 8.25] },
  { id: "cto", name: "CTO", at: [0, 9.2, 4.7, 4], closed: true, floor: "carpet", sign: [0.75, 12.25] },
  { id: "engineering", name: "Engineering", at: [5.9, 6.5, 4.95, 10.1], floor: "carpet", sign: [6.2, 16.95] },
  { id: "agents", name: "Agents", at: [0, 13.2, 4.7, 4.8], floor: "carpet", sign: [1.55, 15.65] },
  { id: "server", name: "Server room", at: [0, 18, 10.95, 1.8], room: true, floor: "tile", sign: [5.4, 18.9] },
  { id: "washroom", name: "Lose your weight", at: [10.95, 6.4, 3.45, 6.9], closed: true, floor: "tile", sign: [11.15, 12.5] },
  { id: "reception", name: "Reception", at: [14.4, 6.4, 7.5, 6.9], floor: "carpet", sign: [15.4, 7.7] },
  { id: "hr", name: "HR room", at: [26.9, 5.2, 5.1, 4.4], room: true, floor: "carpet", sign: [27.3, 5.95] },
];

export type Line = [x1: number, z1: number, x2: number, z2: number];
/** The glass round the reception bends from its north side to its east. */
const bend = (degrees: number): Point => [19.1 + 2.8 * Math.sin((degrees * Math.PI) / 180), 9.6 - 3.2 * Math.cos((degrees * Math.PI) / 180)];
const curve = (from: number, to: number): Line[] => Array.from({ length: (to - from) / 10 }, (_, i) => [...bend(from + i * 10), ...bend(from + (i + 1) * 10)]);
/** Glass between the rooms and the floor. A gap is a door. */
export const GLASS: Line[] = [
  [0, 5.2, 4.7, 5.2], [4.7, 5.2, 4.7, 9.2], [4.7, 9.2, 4.7, 13.2],
  [26.9, 0, 26.9, 3.6], [26.9, 6.8, 26.9, 9.6],
  [19.1, 6.4, 19.1, 7.4], [19.1, 7.4, 21.2, 7.4], ...curve(0, 60), [21.9, 9.4, 21.9, 13.3],
];
/** Walls you see over: the camera only looks from the front. */
export const WALLS: Line[] = [
  [0, 9.2, 4.7, 9.2], [0, 13.2, 4.7, 13.2], [0, 18, 8.4, 18], [9.8, 18, 10.95, 18],
  [10.95, 6.4, 19.1, 6.4], [10.95, 6.4, 10.95, 19.8], [14.4, 6.4, 14.4, 13.3], [10.95, 13.3, 26.9, 13.3],
  [26.9, 5.2, 32, 5.2], [26.9, 9.6, 32, 9.6], [26.9, 9.6, 26.9, 13.3], [32, 0, 32, 9.6], [0, 19.8, 10.95, 19.8],
];

const within = ([x, z]: Point, [left, top, w, d]: Box) => x > left && x < left + w && z > top && z < top + d;
/** Whether there's floor there that people may walk on. */
export const isOpen = (at: Point): boolean => FLOORS.some((box) => within(at, box)) && !ZONES.some((zone) => zone.closed && within(at, zone.at));

/** Where people come in, and how far from it, so two don't land on each other. */
export const DOOR: Box = [22.8, 7.2, 2.8, 1.8];
/** Where an agent waits with nothing to do. */
export const SPOTS: Point[] = [[3.4, 4.2], [23.2, 10.2], [6.6, 4.2], [24.9, 10.8], [5.4, 9.6], [23.4, 11.9], [21, 5.6], [24.9, 12.4]];

/** Whether someone is in a seat: walks are rounded on their way through the server, so near is the same. */
export const isTaken = (seat: Point, walks: Walk[]): boolean =>
  walks.some(({ path, sit }) => sit !== undefined && Math.hypot(path.at(-1)![0] - seat[0], path.at(-1)![1] - seat[1]) < 0.1);

/** The room a point is in, or null out on the floor. */
export const roomAt = (point: Point): string | null =>
  ZONES.find(({ room, at }) => room && within(point, at))?.id ?? null;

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
  /** Tables of six: three desks a side, end to end. */
  const across = (kind: string, x: number, z: number, r: number) => [-1.4, 0, 1.4].forEach((step) => put(kind, x + step, z, r));
  const along = (x: number, z: number, r: number) => [-1.4, 0, 1.4].forEach((step) => put("desk", x, z + step, r));

  // The playground.
  put("tennis", 4.9, 2.55);
  put("shelves", 5.7, 0.28);
  put("pouf", 5.3, 0.85), put("pouf", 6.1, 0.85);
  put("beanbag", 0.8, 0.75), put("beanbagblack", 1.55, 4.35);
  put("sofa", 0.7, 2.3, 1), put("sofa", 8.8, 1.8, 3);
  put("lectern", 0.6, 3.62, 1);
  put("monitor", 0.14, 4.4, 1);
  put("fan", 8.8, 4.55);
  put("partition", 9.75, 0.95, 1), put("partition", 9.75, 2.65, 1);

  // Support and marketing, along the windows.
  for (const x of [12, 16, 20, 23.9]) along(x + 0.35, 2.5, 1), along(x - 0.35, 2.5, 3);
  put("booth", 25.95, 0.6);

  // Engineering.
  put("partition", 7.45, 5.8), put("partition", 9.15, 5.8);
  for (const z of [7.95, 11.55, 15.15]) across("desk", 8.3, z - 0.35, 2), across("desk", 8.3, z + 0.35, 0);

  // The agents' corner, by the server room.
  across("bench", 2.35, 13.75, 0), across("bench", 2.35, 17.45, 2);
  put("monitor", 0.1, 15.6, 1), put("aquarium", 0.4, 15.6, 1);
  put("rack", 0.7, 18.5), put("rack", 1.5, 18.5);
  put("pouf", 3.5, 18.7), put("pouf", 4.5, 18.7);

  // The CEO's and the CTO's rooms.
  for (const z of [7.05, 11.05]) put("bigdesk", 2.35, z, 3), put("plant", 0.45, z - 1.35), put("bookcase", 0.3, z + 1.1, 1);
  for (const x of [11.7, 12.7, 13.7]) put("toilet", x, 7.7);

  // The reception.
  put("reception", 19, 10.6, 1);
  put("sofa", 15.2, 10.4, 1), put("sofa", 17.2, 12.75, 2);
  put("palm", 20.1, 6.95), put("palm", 15, 12.75);

  // Past it, the awards, the conference room and HR.
  put("awards", 26.5, 11.5, 3);
  put("palm", 26.35, 7.8), put("palm", 26.35, 9.2);
  put("meeting", 29.4, 2.3, 1);
  put("screen", 29.4, 4.9, 2);
  put("palm", 31.5, 0.55);
  put("hrdesk", 30, 7.7, 1);
  put("sofa", 27.6, 8.4, 1);
  put("bookcase", 31.5, 5.6);
  return items;
}
