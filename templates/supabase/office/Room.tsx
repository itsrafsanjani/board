import { useMemo } from "react";
import { CanvasTexture, RepeatWrapping, Shape, SRGBColorSpace } from "three";
import { lettering } from "./lettering.ts";
import { FLOOR, GLASS, ZONES, type Zone } from "./world.ts";

// The shell of the office: its floor, its two back walls with their windows, the glass rooms, and the rugs.

const WALL = 2.5;

/** Floorboards, drawn once. */
function useBoards(): CanvasTexture {
  return useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const draw = canvas.getContext("2d")!;
    // The same boards each time: a small sequence instead of chance.
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let row = 0; row < 8; row++) {
      let x = -next() * 200;
      while (x < 512) {
        const length = 170 + next() * 150;
        draw.fillStyle = `hsl(${35 + next() * 5} ${40 + next() * 12}% ${84 + next() * 5}%)`;
        draw.fillRect(x, row * 64, length, 64);
        draw.fillStyle = "rgba(120,92,80,.13)";
        draw.fillRect(x, row * 64, 2, 64);
        x += length;
      }
      draw.fillStyle = "rgba(120,92,80,.16)";
      draw.fillRect(0, row * 64, 512, 2);
    }
    const texture = new CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(FLOOR.w / 4, FLOOR.d / 4);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }, []);
}

function rounded(w: number, d: number, r: number): Shape {
  const [x, y] = [-w / 2, -d / 2];
  return new Shape().moveTo(x + r, y).lineTo(x + w - r, y).quadraticCurveTo(x + w, y, x + w, y + r).lineTo(x + w, y + d - r).quadraticCurveTo(x + w, y + d, x + w - r, y + d).lineTo(x + r, y + d).quadraticCurveTo(x, y + d, x, y + d - r).lineTo(x, y + r).quadraticCurveTo(x, y, x + r, y);
}

function Rug({ at: [x, z, w, d], color, inset = 0.25 }: { at: Zone["at"]; color: string; inset?: number }) {
  const shape = useMemo(() => rounded(w - inset * 2, d - inset * 2, 0.45), [w, d, inset]);
  return (
    <mesh position={[x + w / 2, 0.012, z + d / 2]} rotation-x={-Math.PI / 2} receiveShadow>
      <shapeGeometry args={[shape]} />
      <meshStandardMaterial color={color} roughness={1} />
    </mesh>
  );
}

function Window({ at, turn = 0 }: { at: [number, number, number]; turn?: number }) {
  const frame = <meshStandardMaterial color="#ffffff" roughness={0.7} />;
  return (
    <group position={at} rotation-y={turn}>
      <mesh><boxGeometry args={[1.7, 1.25, 0.06]} />{frame}</mesh>
      <mesh position-z={0.035}><planeGeometry args={[1.5, 1.05]} /><meshBasicMaterial color="#bcd3ff" /></mesh>
      <mesh position={[0, 0, 0.05]}><boxGeometry args={[0.06, 1.05, 0.03]} />{frame}</mesh>
      <mesh position={[0, 0, 0.05]}><boxGeometry args={[1.5, 0.06, 0.03]} />{frame}</mesh>
      <mesh position={[0, -0.68, 0.1]} castShadow><boxGeometry args={[1.85, 0.07, 0.24]} />{frame}</mesh>
    </group>
  );
}

function Glass({ from: [x1, z1, x2, z2] }: { from: (typeof GLASS)[number] }) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  return (
    <group position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]} rotation-y={x1 === x2 ? Math.PI / 2 : 0}>
      <mesh position-y={0.72}><boxGeometry args={[length, 1.2, 0.04]} /><meshStandardMaterial color="#dfe8ff" transparent opacity={0.28} roughness={0.1} depthWrite={false} /></mesh>
      {[0.06, 1.36].map((y) => <mesh key={y} position-y={y} castShadow><boxGeometry args={[length + 0.08, y < 1 ? 0.12 : 0.08, 0.1]} /><meshStandardMaterial color="#8f92e6" roughness={0.8} /></mesh>)}
      {[-length / 2, length / 2].map((x) => <mesh key={x} position={[x, 0.7, 0]} castShadow><boxGeometry args={[0.1, 1.4, 0.1]} /><meshStandardMaterial color="#8f92e6" roughness={0.8} /></mesh>)}
    </group>
  );
}

function Picture({ at, size: [w, h], colors: [paper, big, small], turn = 0 }: { at: [number, number, number]; size: [number, number]; colors: [string, string, string]; turn?: number }) {
  return (
    <group position={at} rotation-y={turn}>
      <mesh castShadow><boxGeometry args={[w, h, 0.05]} /><meshStandardMaterial color="#2c2b52" roughness={0.8} /></mesh>
      <mesh position-z={0.027}><planeGeometry args={[w - 0.1, h - 0.1]} /><meshStandardMaterial color={paper} /></mesh>
      <mesh position={[-w * 0.1, -h * 0.08, 0.03]}><circleGeometry args={[h * 0.27, 24]} /><meshStandardMaterial color={big} /></mesh>
      <mesh position={[w * 0.18, h * 0.14, 0.033]}><circleGeometry args={[h * 0.14, 24]} /><meshStandardMaterial color={small} /></mesh>
    </group>
  );
}

const TEAMS: Zone["at"][] = [[1.6, 6.7, 7.2, 4.4], [10.6, 6.7, 7.2, 4.4], [1.6, 12.7, 7.2, 4.4], [10.6, 12.7, 7.2, 4.4]];
const TEAM_COLORS = ["#dddcfb", "#cdf0e3", "#d3e5ff", "#fdeab9"];

/** Words on the floor, or with `upright`, along the side of the building. They start at `at`, and are `size` tall. */
function Painted({ text, at: [x, y, z], size, color, upright = false }: { text: string; at: [number, number, number]; size: number; color: string; upright?: boolean }) {
  const { map, ratio } = useMemo(() => lettering(text, color), [text, color]);
  return (
    <mesh position={[x + (size * 1.33 * ratio) / 2, y, z]} rotation-x={upright ? 0 : -Math.PI / 2}>
      <planeGeometry args={[size * 1.33 * ratio, size * 1.33]} />
      <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

export function Room() {
  const boards = useBoards();
  const paint = <meshStandardMaterial color="#ffffff" emissive="#e9ebff" emissiveIntensity={0.16} roughness={0.95} />;
  const skirting = <meshStandardMaterial color="#c9c8f6" roughness={0.8} />;
  const { w, d } = FLOOR;
  return (
    <group>
      <mesh position={[w / 2, 0, d / 2]} rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[w, d]} /><meshStandardMaterial map={boards} roughness={0.75} /></mesh>
      {/* The slab the office stands on, in the sky, with its name along the front. */}
      <mesh position={[w / 2, -0.61, d / 2]} receiveShadow><boxGeometry args={[w + 0.5, 1.2, d + 0.5]} /><meshStandardMaterial color="#5d5cf5" roughness={0.7} /></mesh>
      <mesh position={[w / 2, -1.5, d / 2]}><boxGeometry args={[w - 1.6, 0.6, d - 1.6]} /><meshStandardMaterial color="#2c2b6e" roughness={0.8} /></mesh>
      <mesh position={[w / 2, WALL / 2, -0.12]} receiveShadow castShadow><boxGeometry args={[w + 0.5, WALL, 0.24]} />{paint}</mesh>
      <mesh position={[-0.12, WALL / 2, d / 2]} receiveShadow castShadow><boxGeometry args={[0.24, WALL, d]} />{paint}</mesh>
      <mesh position={[w / 2, 0.08, 0.02]}><boxGeometry args={[w, 0.16, 0.05]} />{skirting}</mesh>
      <mesh position={[0.02, 0.08, d / 2]}><boxGeometry args={[0.05, 0.16, d]} />{skirting}</mesh>
      <mesh position={[w / 2, WALL + 0.04, -0.12]}><boxGeometry args={[w + 0.56, 0.08, 0.32]} />{skirting}</mesh>
      <mesh position={[-0.12, WALL + 0.04, d / 2]}><boxGeometry args={[0.32, 0.08, d]} />{skirting}</mesh>
      {[1.5, 4.5, 7.5, 10.5, 22.8, 25.6].map((x) => <Window key={x} at={[x, 1.6, 0.01]} />)}
      {[2.5, 6.2, 9.2, 12.6, 15.8].map((z) => <Window key={z} at={[0.01, 1.5, z]} turn={Math.PI / 2} />)}
      <Picture at={[0.02, 1.55, 4.3]} size={[0.9, 1.1]} colors={["#eeeefe", "#5d5cf5", "#ffb03a"]} turn={Math.PI / 2} />
      <Picture at={[0.02, 1.5, 7.7]} size={[1, 0.8]} colors={["#ffffff", "#3dd6a3", "#2c2b52"]} turn={Math.PI / 2} />
      <Picture at={[0.02, 1.5, 14.2]} size={[0.8, 1]} colors={["#fff3d6", "#ffb03a", "#5d5cf5"]} turn={Math.PI / 2} />
      <Picture at={[24.2, 1.7, 0.02]} size={[0.8, 0.8]} colors={["#e6f0ff", "#ff7a59", "#3dd6a3"]} />
      {GLASS.map((wall) => <Glass key={wall.join()} from={wall} />)}
      {TEAMS.map((at, i) => <Rug key={i} at={at} color={TEAM_COLORS[i]!} inset={0} />)}
      {ZONES.map((zone) => <Rug key={zone.id} at={zone.at} color={zone.color} />)}
      {ZONES.map(({ id, name, at: [x, z, w, deep], room }) => <Painted key={id} text={name} size={0.46} at={[x + 0.35, 0.02, room ? z + deep + 0.4 : z === 0 ? z + deep - 0.5 : z - 0.45]} color="#7d7cd6" />)}
      <Painted text={document.title} size={1.05} at={[w / 2 - 1.5, -0.62, d + 0.27]} color="#ffffff" upright />
    </group>
  );
}
