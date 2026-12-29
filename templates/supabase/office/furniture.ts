import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import { Box3, BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CATALOG, MODELS } from "./catalog.ts";
import type { Item } from "./world.ts";

// Kenney's models are flat colors, a material each. Here their colors go into the vertices, in one
// warm palette, and the whole office becomes one mesh: one draw, however much is in it.

const PALETTE: Record<string, string> = {
  wood: "#ecd7b6", woodDark: "#b08d70", metal: "#dfe2f3", metalLight: "#ffffff", metalMedium: "#5b5d7d", metalDark: "#2c2b52",
  plant: "#3fae7c", glass: "#d5e6ff", fur: "#c08a5c", lamp: "#ffe49a", _defaultMat: "#ffffff",
  carpetDarker: "#5d5cf5", carpetWhite: "#ffffff", carpetBlue: "#ffc545",
};
/** Where one model's wood or metal isn't like the others'. */
const OWN: Record<string, string> = {
  "table/wood": "#d9b98f", "tableRound/wood": "#ffffff", "tableCoffee/wood": "#d9b98f", "bookcaseOpen/wood": "#ffffff", "cabinetTelevision/wood": "#ffffff", "cabinetTelevisionDoors/wood": "#ffffff",
  "chairRounded/wood": "#ffb03a", "pottedPlant/wood": "#ffffff", "plantSmall1/wood": "#ffffff", "plantSmall3/wood": "#5d5cf5", "stoolBarSquare/wood": "#2c2b52", "sideTable/wood": "#ffffff", "kitchenCabinet/wood": "#ffffff", "kitchenCabinetDrawer/wood": "#ffffff", "kitchenSink/wood": "#ffffff",
  "kitchenCabinet/woodDark": "#ecd7b6", "kitchenCabinetDrawer/woodDark": "#ecd7b6", "kitchenSink/woodDark": "#ecd7b6", "kitchenCoffeeMachine/metalMedium": "#ff7a59", "loungeSofaLong/wood": "#2c2b52", "loungeChair/wood": "#2c2b52", "pottedPlant/woodDark": "#6a5a63", "desk/metal": "#ffffff",
};
/** Models drawn larger than the kit's own scale. */
const LARGER: Record<string, number> = { pottedPlant: 1.55, plantSmall1: 1.5, plantSmall3: 1.9, lampRoundFloor: 1.15, loungeSofaLong: 1.32, loungeChair: 1.32 };
/**
 * Seats made for these people, who are mostly head and hold their arms out: a back that ends below the
 * head, and nothing at the sides. `seat` is how high it is in the kit, `low` and `back` how much of
 * what's under and over it is kept.
 */
const SEATS: Record<string, { seat: number; low?: number; back?: number; armless?: boolean }> = {
  chairDesk: { seat: 0.35, back: 0.46, armless: true }, chairCushion: { seat: 0.36, back: 0.78 }, chairRounded: { seat: 0.33, back: 0.78 }, stoolBarSquare: { seat: 0.61, low: 0.58 },
  loungeSofaLong: { seat: 0.46, low: 0.76, back: 0.7 }, loungeChair: { seat: 0.46, low: 0.76, back: 0.7 },
};
function reseat(geometry: BufferGeometry, { seat, low = 1, back = 1, armless }: (typeof SEATS)[string]): BufferGeometry {
  const at = geometry.getAttribute("position");
  const kept: number[] = [];
  for (let i = 0; i < at.count; i += 3) {
    const corners = [i, i + 1, i + 2];
    const [x, y] = [corners.reduce((sum, corner) => sum + at.getX(corner), 0) / 3, corners.reduce((sum, corner) => sum + at.getY(corner), 0) / 3];
    if (!(armless && y > seat - 0.14 && Math.abs(x) > 0.13)) kept.push(...corners);
  }
  for (let i = 0; i < at.count; i++) at.setY(i, Math.min(at.getY(i), seat) * low + Math.max(0, at.getY(i) - seat) * back);
  return geometry.setIndex(kept).toNonIndexed();
}
/** Screens and lamps light themselves. */
const GLOW: Record<string, string> = { "computerScreen/metal": "#9fb4ff", "laptop/metal": "#b9ffe2", "televisionModern/metal": "#7f7eff", "lampRoundFloor/lamp": "#ffdf94" };

/** Kenney's units to the office's: a desk comes up to the middle of a person. */
const SCALE = 1.5;
const url = (model: string) => `${document.querySelector<HTMLMetaElement>('meta[name="inspect-base"]')?.content ?? ""}/models/furniture/${model}.glb`;
const URLS = MODELS.map(url);

type Piece = { geometry: BufferGeometry; glow: boolean };

/** A model as plain geometry with its colors in it, standing on the floor with its middle at 0. `null` is the piece's own cloth. */
function pieces(model: string, scene: Object3D): { geometry: BufferGeometry; color: string | null; glow: boolean }[] {
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene);
  const scale = SCALE * (LARGER[model] ?? 1);
  const settle = new Matrix4().makeScale(scale, scale, scale).multiply(new Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2));
  const found: { geometry: BufferGeometry; color: string | null; glow: boolean }[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const material = (object.material as MeshStandardMaterial).name.replace(/\.\d+$/, "");
    const source = object.geometry as BufferGeometry;
    const geometry = new BufferGeometry();
    for (const name of ["position", "normal"] as const) geometry.setAttribute(name, source.getAttribute(name).clone());
    if (source.index) geometry.setIndex(source.index.clone());
    geometry.applyMatrix4(object.matrixWorld).applyMatrix4(settle);
    const glow = GLOW[`${model}/${material}`];
    const shape = SEATS[model];
    const cloth = material === "carpet";
    found.push({ geometry: shape ? reseat(geometry.toNonIndexed(), cloth ? { ...shape, armless: false } : shape) : geometry.toNonIndexed(), color: glow ?? (cloth ? null : (OWN[`${model}/${material}`] ?? PALETTE[material] ?? "#e8dccb")), glow: glow !== undefined });
  });
  return found;
}

const paint = (geometry: BufferGeometry, color: string): BufferGeometry => {
  const { r, g, b } = new Color(color);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
  return geometry.setAttribute("color", new BufferAttribute(colors, 3));
};

const UP = new Vector3(0, 1, 0);
const turned = (x: number, y: number, z: number, radians: number) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, radians), new Vector3(1, 1, 1));

export type Furniture = { solid: BufferGeometry | null; glow: BufferGeometry | null };

/** Every item's geometry, in at most two meshes: what the light falls on, and what gives its own. */
export function useFurniture(items: Item[]): Furniture {
  const loaded = useGLTF(URLS, false, false);
  const models = useMemo(() => new Map(MODELS.map((model, i) => [model, pieces(model, loaded[i]!.scene)])), [loaded]);
  return useMemo(() => {
    const all: Piece[] = items.flatMap((item) => {
      const kind = CATALOG[item.kind];
      if (!kind) return [];
      const at = turned(item.x, 0, item.z, (item.r * Math.PI) / 2);
      return kind.parts.flatMap(([model, x, y, z, degrees = 0]) => {
        const place = at.clone().multiply(turned(x, y, z, (degrees * Math.PI) / 180));
        return models.get(model)!.map(({ geometry, color, glow }) => ({ geometry: paint(geometry.clone().applyMatrix4(place), color ?? kind.cloth ?? "#8a90ee"), glow }));
      });
    });
    const merged = (glow: boolean) => {
      const some = all.filter((piece) => piece.glow === glow).map(({ geometry }) => geometry);
      return some.length > 0 ? mergeGeometries(some) : null;
    };
    return { solid: merged(false), glow: merged(true) };
  }, [items, models]);
}
useGLTF.preload(URLS, false, false);
