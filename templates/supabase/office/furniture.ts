import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import { Box3, BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CATALOG, MODELS } from "./catalog.ts";
import type { Item } from "./world.ts";

// Kenney's models are flat colors, a material each. Here their colors go into the vertices, in one
// warm palette, and the whole office becomes one mesh: one draw, however much is in it.

const PALETTE: Record<string, string> = {
  wood: "#e8c49a", woodDark: "#a5744f", metal: "#ece4d8", metalLight: "#fbf6ee", metalMedium: "#6d6a75", metalDark: "#403d4a",
  plant: "#5fa05a", glass: "#cfe6e4", fur: "#b07d4f", lamp: "#ffe3a1", _defaultMat: "#fdf8f0",
  carpetDarker: "#b8574a", carpetWhite: "#fdf8f0", carpetBlue: "#f3d9a4",
};
/** Where one model's wood or metal isn't like the others'. */
const OWN: Record<string, string> = {
  "table/wood": "#a8714b", "tableRound/wood": "#f3e6d6", "tableCoffee/wood": "#a8714b", "bookcaseOpen/wood": "#b98058", "cabinetTelevision/wood": "#a8714b", "cabinetTelevisionDoors/wood": "#a8714b",
  "chairRounded/wood": "#e0906a", "pottedPlant/wood": "#d2795a", "plantSmall1/wood": "#fdf3e4", "plantSmall3/wood": "#d2795a", "stoolBarSquare/wood": "#8f7fc0", "kitchenCabinet/wood": "#8fb0a0", "kitchenCabinetDrawer/wood": "#8fb0a0", "kitchenSink/wood": "#8fb0a0",
  "kitchenCabinet/woodDark": "#fbf3e6", "kitchenCabinetDrawer/woodDark": "#fbf3e6", "kitchenSink/woodDark": "#fbf3e6", "kitchenCoffeeMachine/metalMedium": "#c9553f", "loungeSofaLong/wood": "#8c5a3a", "loungeChair/wood": "#8c5a3a", "pottedPlant/woodDark": "#6b4630", "desk/metal": "#fdf8f0",
};
/** Models drawn larger than the kit's own scale. */
const LARGER: Record<string, number> = { pottedPlant: 1.55, plantSmall1: 1.5, plantSmall3: 1.9, lampRoundFloor: 1.15 };
/** Screens and lamps light themselves. */
const GLOW: Record<string, string> = { "computerScreen/metal": "#a9dcff", "laptop/metal": "#bfe3ff", "televisionModern/metal": "#8ecbf5", "lampRoundFloor/lamp": "#ffdf94" };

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
    found.push({ geometry: geometry.toNonIndexed(), color: glow ?? (material === "carpet" ? null : (OWN[`${model}/${material}`] ?? PALETTE[material] ?? "#e8dccb")), glow: glow !== undefined });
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
        return models.get(model)!.map(({ geometry, color, glow }) => ({ geometry: paint(geometry.clone().applyMatrix4(place), color ?? kind.cloth ?? "#d9795d"), glow }));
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
