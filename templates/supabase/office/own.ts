import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Matrix4, SphereGeometry, TorusGeometry } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// The furniture Kenney's kit doesn't have, out of boxes, tubes and balls. In the office's own units, standing on the floor.

export type Shape = { geometry: BufferGeometry; color: string | null; glow: boolean };
type At = [x: number, y: number, z: number];

const [OAK, EDGE, WHITE, INK, STEEL, WARM] = ["#dcbd92", "#c4a071", "#ffffff", "#25272d", "#9aa0aa", "#ffe3ae"];
const GOLD = "#e9b530";

/** Position and normal only, one corner per point: what the kit's models are merged with. */
const plain = (geometry: BufferGeometry): BufferGeometry => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute("uv");
  return flat;
};
const move = (geometry: BufferGeometry, [x, y, z]: At, turn = 0, tilt = 0) => plain(geometry).applyMatrix4(new Matrix4().makeRotationX(tilt)).applyMatrix4(new Matrix4().makeRotationY(turn)).applyMatrix4(new Matrix4().makeTranslation(x, y, z));

/** `y` is where a box or a tube stands. A color of null is the piece's own cloth. */
const box = (color: string | null, [x, y, z]: At, [w, h, d]: At, { turn = 0, tilt = 0, glow = false, soft = 0 } = {}): Shape => ({ geometry: move(soft ? new RoundedBoxGeometry(w, h, d, 3, soft) : new BoxGeometry(w, h, d), [x, y + h / 2, z], turn, tilt), color, glow });
const tube = (color: string | null, [x, y, z]: At, [top, bottom, h]: At, { turn = 0, tilt = 0, glow = false, sides = 18 } = {}): Shape => ({ geometry: move(new CylinderGeometry(top, bottom, h, sides), [x, y + h / 2, z], turn, tilt), color, glow });
const ball = (color: string | null, at: At, [w, h, d]: At): Shape => ({ geometry: move(new SphereGeometry(1, 16, 12).scale(w, h, d), at), color, glow: false });

/** A long leaf that rises and falls over. */
function leaf(turn: number, long: number, wide: number, rise: number, fall: number, from: number): BufferGeometry {
  const steps = 7;
  const at = (i: number, side: number): number[] => {
    const t = i / steps;
    return [side * wide * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)) ** 0.8, from + rise * t - fall * t * t, long * t];
  };
  const corners: number[][] = [];
  for (let i = 0; i < steps; i++) {
    const [a, b, c, d] = [at(i, -1), at(i, 1), at(i + 1, -1), at(i + 1, 1)];
    // Both faces: it's seen from above and below.
    corners.push(a, b, c, b, d, c, a, c, b, b, c, d);
  }
  const made = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(corners.flat(), 3));
  made.computeVertexNormals();
  return made.applyMatrix4(new Matrix4().makeRotationY(turn));
}

/** A table's top on two white frames, one at each end. */
const table = (w: number, d: number, frames = [-w / 2 + 0.04, w / 2 - 0.04]): Shape[] => [
  box(OAK, [0, 0.52, 0], [w, 0.05, d]),
  ...frames.flatMap((x) => [box(WHITE, [x, 0, -d / 2 + 0.04], [0.06, 0.52, 0.06]), box(WHITE, [x, 0, d / 2 - 0.04], [0.06, 0.52, 0.06]), box(WHITE, [x, 0, 0], [0.06, 0.05, d - 0.04]), box(WHITE, [x, 0.46, 0], [0.06, 0.06, d - 0.04])]),
];

/** A sack somebody sat in: low in the middle, high at the back. */
function sack(): BufferGeometry {
  const made = new SphereGeometry(1, 24, 18);
  const at = made.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const back = Math.max(0, -z - 0.1);
    at.setXYZ(i, x * 0.48, y > 0 ? 0.26 + y * (0.16 + back * 0.5) : 0.26 + y * 0.26, z * 0.48 - (y > 0 ? back * y * 0.06 : 0));
  }
  made.computeVertexNormals();
  return plain(made);
}

function cup(x: number, y: number, size: number): Shape[] {
  return [box(INK, [x, y, 0], [size * 0.8, size * 0.4, size * 0.8]), tube(GOLD, [x, y + size * 0.4, 0], [size * 0.12, size * 0.2, size * 0.6]), tube(GOLD, [x, y + size, 0], [size * 0.5, size * 0.18, size * 0.9]), { geometry: move(new TorusGeometry(size * 0.52, size * 0.07, 6, 14), [x, y + size * 1.5, 0]), color: GOLD, glow: false }];
}

/** The front of the reception desk, bent around whoever's behind it. */
const bent = (r: number, deep: number, y: number, h: number, color: string): Shape[] =>
  Array.from({ length: 12 }, (_, i) => {
    const angle = ((i - 5.5) / 12) * 1.3;
    return box(color, [Math.sin(angle) * r, y, 1.72 - Math.cos(angle) * r], [(r * 1.3) / 12 + 0.03, h, deep], { turn: -angle });
  });

const make: Record<string, () => Shape[]> = {
  "@worktop": () => table(1.4, 0.7),
  "@bigtop": () => [...table(2, 0.9), box(WHITE, [0.7, 0, 0.05], [0.42, 0.5, 0.6])],
  "@longtop": () => table(3.4, 1.4, [-1.6, 0, 1.6]),
  "@bottle": () => [tube("#38b6c4", [0, 0, 0], [0.04, 0.045, 0.17]), tube(WHITE, [0, 0.17, 0], [0.028, 0.028, 0.04])],
  "@tennis": () => [
    box("#2463b8", [0, 0.62, 0], [3.4, 0.06, 1.9]),
    ...([[0, 0.93, 3.4, 0.04], [0, -0.93, 3.4, 0.04], [0, 0, 3.4, 0.02], [1.68, 0, 0.04, 1.9], [-1.68, 0, 0.04, 1.9]] as const).map(([x, z, w, d]) => box(WHITE, [x, 0.676, z], [w, 0.01, d])),
    box("#dfe3ea", [0, 0.68, 0], [0.015, 0.17, 2.06]), box(WHITE, [0, 0.84, 0], [0.03, 0.03, 2.08]), box(INK, [0, 0.6, 1.03], [0.06, 0.28, 0.05]), box(INK, [0, 0.6, -1.03], [0.06, 0.28, 0.05]),
    ...[-1.2, -0.35, 0.35, 1.2].flatMap((x) => [box(STEEL, [x, 0.08, 0.7], [0.07, 0.54, 0.07]), box(STEEL, [x, 0.08, -0.7], [0.07, 0.54, 0.07]), box(STEEL, [x, 0.06, 0], [0.07, 0.06, 1.5])]),
    tube("#d5303a", [-1.1, 0.69, 0.4], [0.13, 0.13, 0.025]), box(OAK, [-1.1, 0.69, 0.57], [0.05, 0.025, 0.14]), tube(INK, [1.15, 0.69, -0.35], [0.13, 0.13, 0.025]), box(OAK, [1.15, 0.69, -0.18], [0.05, 0.025, 0.14]), ball(WHITE, [0.5, 0.72, 0.3], [0.04, 0.04, 0.04]),
  ],
  "@beanbag": () => [{ geometry: sack(), color: null, glow: false }],
  "@pouf": () => [box("#cdc5bb", [0, 0, 0], [0.5, 0.42, 0.5], { soft: 0.05 })],
  "@partition": () => [box(OAK, [0, 0, 0], [1.68, 0.78, 0.44]), box("#5a4636", [0, 0.775, 0], [1.56, 0.012, 0.32]), ...[0.5, 0.62].map((y) => box(EDGE, [0, y, 0], [1.7, 0.012, 0.46]))],
  "@palm": () => [
    box(OAK, [0, 0, 0], [0.5, 0.36, 0.5]), ...[0.11, 0.23].map((y) => box(EDGE, [0, y, 0], [0.515, 0.016, 0.515])), box("#5a4636", [0, 0.355, 0], [0.42, 0.012, 0.42]),
    tube("#8a6b4a", [0, 0.36, 0], [0.03, 0.045, 0.28]),
    ...Array.from({ length: 11 }, (_, i): Shape => ({ geometry: leaf(i * 2.4, 0.5 + (i % 3) * 0.07, 0.07, 0.95 - (i % 4) * 0.12, 0.72, 0.56), color: ["#2f8f4e", "#3da55c", "#53b56a"][i % 3]!, glow: false })),
  ],
  "@bush": () => Array.from({ length: 13 }, (_, i): Shape => ({ geometry: leaf(i * 2.4, 0.2 + (i % 3) * 0.06, 0.075, 0.55 - (i % 4) * 0.09, 0.28, 0), color: ["#2c8a4b", "#46ad5f", "#8fcf6a"][i % 3]!, glow: false })),
  "@fern": () => Array.from({ length: 9 }, (_, i): Shape => ({ geometry: leaf(i * 2.4, 0.1 + (i % 3) * 0.05, 0.05, 0.75 - (i % 3) * 0.12, 0.08, 0), color: ["#3b9a55", "#c5dc8a", "#5fb86a"][i % 3]!, glow: false })),
  "@shelves": () => [
    box(WHITE, [-1.02, 0, 0], [0.14, 2.3, 0.42]), box(WHITE, [1.02, 0, 0], [0.14, 2.3, 0.42]), box("#b9b3ac", [0, 0, -0.18], [2, 2.3, 0.04]), box(WHITE, [0, 2.22, 0], [2.1, 0.08, 0.42]),
    ...[0.76, 1.22, 1.68].flatMap((y) => [box(WHITE, [0, y, 0], [1.96, 0.07, 0.36]), box(WARM, [0, y - 0.05, -0.12], [1.88, 0.04, 0.05], { glow: true })]),
  ],
  // Open at the back, so the cups show from behind too.
  "@awards": () => [
    ...[-1.4, 1.4].map((x) => box(WHITE, [x, 0, 0], [0.07, 1.5, 0.36])),
    ...[0.12, 0.58, 1.04, 1.5].flatMap((y) => [box(WHITE, [0, y, 0], [2.86, 0.06, 0.36]), ...(y > 0.2 ? [box(WARM, [0, y - 0.035, 0], [2.7, 0.03, 0.06], { glow: true })] : [])]),
    ...cup(-1.1, 1.56, 0.17), ...cup(-0.72, 1.56, 0.13), ...cup(1.1, 1.56, 0.2), box("#1c4fc4", [0.05, 1.56, 0], [0.4, 0.34, 0.05], { tilt: -0.2 }), tube("#dfe3ea", [0.05, 1.57, 0.06], [0.13, 0.13, 0.02], { tilt: Math.PI / 2 - 0.2 }),
    ...cup(-0.3, 1.1, 0.14), ...cup(0.95, 1.1, 0.16), box("#7a4a2c", [0.35, 1.1, 0], [0.3, 0.27, 0.04]), box(WHITE, [0.35, 1.13, 0], [0.22, 0.2, 0.06]), ...[-1.1, -0.9, -0.7].map((x) => box("#2f9ad6", [x, 1.1, 0], [0.12, 0.24, 0.04])),
    ...cup(-1, 0.64, 0.15), ...cup(0.1, 0.64, 0.14), box(INK, [0.6, 0.64, 0], [0.32, 0.26, 0.04]), box("#f0d9a0", [0.6, 0.67, 0], [0.24, 0.19, 0.06]), box("#6db33f", [-0.45, 0.64, 0], [0.26, 0.26, 0.04]),
  ],
  "@booth": () => {
    const RED = "#d3202c";
    const side = (turn: number): Shape[] => {
      const [x, z] = [Math.sin(turn) * 0.43, Math.cos(turn) * 0.43];
      return [box("#f3dfae", [x * 0.97, 0.35, z * 0.97], [0.7, 1.45, 0.02], { turn, glow: true }), box(RED, [x, 0, z], [0.8, 0.36, 0.06], { turn }), ...[0.72, 1.08, 1.44].map((y) => box(RED, [x, y, z], [0.8, 0.035, 0.05], { turn })), ...[-0.13, 0.13].map((off) => box(RED, [x + Math.cos(turn) * off, 0.3, z - Math.sin(turn) * off], [0.035, 1.5, 0.05], { turn })), box(WHITE, [x * 1.04, 1.86, z * 1.04], [0.66, 0.13, 0.05], { turn })];
    };
    return [...[-1, 1].flatMap((x) => [-1, 1].map((z) => box(RED, [x * 0.43, 0, z * 0.43], [0.12, 2, 0.12]))), ...[0, 1, 2, 3].flatMap((i) => side((i * Math.PI) / 2)), box(RED, [0, 0, 0], [0.98, 0.08, 0.98]), box(RED, [0, 1.82, 0], [0.94, 0.2, 0.94]), box(RED, [0, 2.02, 0], [0.8, 0.1, 0.8], { soft: 0.04 })];
  },
  "@monitor": () => [box(INK, [0, 0.98, 0], [1.8, 1.04, 0.08]), box("#2d6fe0", [0, 1.03, 0.042], [1.7, 0.94, 0.01], { glow: true }), box("#6aa4ff", [-0.36, 1.2, 0.05], [0.72, 0.09, 0.01], { glow: true }), box("#8ee08a", [-0.22, 1.4, 0.05], [1, 0.09, 0.01], { glow: true }), box("#ffb14a", [-0.46, 1.6, 0.05], [0.52, 0.09, 0.01], { glow: true })],
  "@aquarium": () => [box("#6d2f22", [0, 0, 0], [1.2, 0.5, 0.46]), box("#4a1e16", [0, 0.94, 0], [1.2, 0.08, 0.46]), box("#5fd0c6", [0, 0.5, 0], [1.12, 0.44, 0.4], { glow: true }), box("#d9c08a", [0, 0.5, 0], [1.14, 0.06, 0.42]), ...[-0.4, -0.15, 0.3].map((x, i) => box("#2f9b56", [x, 0.55, 0.2], [0.07, 0.18 + i * 0.05, 0.03])), ...([[0.05, 0.76], [0.4, 0.7], [-0.28, 0.82]] as const).map(([x, y]) => ball("#ff7a2e", [x, y, 0.21], [0.05, 0.03, 0.015]))],
  "@lectern": () => [box(WHITE, [0, 0, 0], [0.44, 0.86, 0.3]), box(WHITE, [0, 0.86, 0.02], [0.6, 0.12, 0.42]), box("#1c74d9", [-0.07, 0.5, 0.155], [0.13, 0.13, 0.01]), box("#6db33f", [0.07, 0.5, 0.155], [0.13, 0.13, 0.01]), box("#f2622e", [0, 0.36, 0.155], [0.13, 0.13, 0.01])],
  "@fan": () => [tube(INK, [0, 0, 0], [0.18, 0.22, 0.06]), tube(INK, [0, 0.05, 0], [0.025, 0.025, 0.85]), { geometry: move(new TorusGeometry(0.27, 0.018, 6, 24), [0, 1.05, 0.05]), color: INK, glow: false }, { geometry: move(new TorusGeometry(0.16, 0.01, 6, 20), [0, 1.05, 0.07]), color: INK, glow: false }, ball(INK, [0, 1.05, 0], [0.07, 0.07, 0.1]), ...[0, 1, 2].map((i): Shape => ({ geometry: plain(new BoxGeometry(0.11, 0.22, 0.012)).applyMatrix4(new Matrix4().makeTranslation(0, 0.13, 0)).applyMatrix4(new Matrix4().makeRotationZ((i * Math.PI * 2) / 3)).applyMatrix4(new Matrix4().makeTranslation(0, 1.05, 0.04)), color: "#6d7480", glow: false }))],
  "@rack": () => [...[-0.31, 0.31].flatMap((x) => [-0.25, 0.25].map((z) => box(INK, [x, 0, z], [0.06, 1.5, 0.06]))), ...[0.04, 0.52, 1, 1.46].map((y) => box("#3c4049", [0, y, 0], [0.66, 0.04, 0.54]))],
  "@counter": () => [...bent(2.1, 0.12, 0, 0.76, WHITE), ...bent(1.95, 0.5, 0.76, 0.04, INK), box(WHITE, [-0.95, 0.8, 0.02], [0.6, 0.14, 0.34], { turn: 0.45 }), box(WARM, [0, 0.02, -0.32], [1.2, 0.03, 0.05], { glow: true })],
};

const made = new Map<string, Shape[]>();
/** A model of our own. Its shapes are for copying, not changing. */
export function own(model: string): Shape[] {
  if (!made.has(model)) made.set(model, make[model]!());
  return made.get(model)!;
}
