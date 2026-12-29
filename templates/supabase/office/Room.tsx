import { useMemo } from "react";
import { CanvasTexture, DoubleSide, Float32BufferAttribute, BufferGeometry, RepeatWrapping, Shape, SRGBColorSpace } from "three";
import { lettering, mark } from "./lettering.ts";
import { FLOOR, FLOORS, GLASS, WALLS, ZONES, type Line, type Point, type Zone } from "./world.ts";

// The shell of the office: its floors, its two back walls with their windows, the low walls and the glass between the rooms.

const WALL = 2.5;
/** Walls inside end below people's shoulders, and the ones round the edge lower still. */
const [LOW, EDGE] = [0.7, 0.32];

type Draw = CanvasRenderingContext2D;
/** A square of floor, drawn once and laid `across` units to a side. The same each time: a small sequence instead of chance. */
function material(across: number, draw: (draw: Draw, next: () => number) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  let seed = 7;
  draw(canvas.getContext("2d")!, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / across, 1 / across);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
const materials = () => ({
  tile: material(2.4, (draw, next) => {
    for (const x of [0, 256]) for (const y of [0, 256]) {
      draw.fillStyle = `hsl(${216 + next() * 10} 14% ${93.5 + next() * 2.5}%)`;
      draw.fillRect(x, y, 256, 256);
      draw.strokeStyle = "rgba(96,108,128,.2)";
      draw.lineWidth = 3;
      draw.strokeRect(x, y, 256, 256);
    }
  }),
  carpet: material(2, (draw, next) => {
    draw.fillStyle = "#565a63";
    draw.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 1500; i++) {
      draw.fillStyle = next() > 0.5 ? "rgba(255,255,255,.07)" : "rgba(0,0,0,.13)";
      draw.fillRect(next() * 512, Math.floor(next() * 64) * 8, 20 + next() * 60, 4);
    }
  }),
  turf: material(2, (draw, next) => {
    draw.fillStyle = "#58a83f";
    draw.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5200; i++) {
      draw.fillStyle = `hsla(${96 + next() * 18} 50% ${30 + next() * 26}% / .55)`;
      draw.fillRect(next() * 512, next() * 512, 3, 7 + next() * 9);
    }
  }),
});

/** One zone's floor, wall to wall. The reception's goes round its glass. */
function Ground({ zone: { id, at: [x, z, w, d], floor }, maps }: { zone: Zone; maps: ReturnType<typeof materials> }) {
  const shape = useMemo(() => {
    const made = new Shape().moveTo(x, -z);
    if (id === "reception") made.lineTo(x + w - 2.8, -z).quadraticCurveTo(x + w - 0.2, -z - 0.2, x + w, -z - 3.2);
    else made.lineTo(x + w, -z);
    return made.lineTo(x + w, -z - d).lineTo(x, -z - d);
  }, [id, x, z, w, d]);
  return <mesh position-y={0.012} rotation-x={-Math.PI / 2} receiveShadow><shapeGeometry args={[shape]} /><meshStandardMaterial map={maps[floor]} roughness={floor === "tile" ? 0.6 : 1} /></mesh>;
}

const white = <meshStandardMaterial color="#ffffff" emissive="#eef1f6" emissiveIntensity={0.16} roughness={0.95} />;
const cap = <meshStandardMaterial color="#c9ced8" roughness={0.8} />;

/** A window with its blind down, and the sun behind it. */
function Window({ at, turn = 0, w = 2 }: { at: [number, number, number]; turn?: number; w?: number }) {
  return (
    <group position={at} rotation-y={turn}>
      <mesh><boxGeometry args={[w, 1.62, 0.05]} />{white}</mesh>
      <mesh position-z={0.03}><planeGeometry args={[w - 0.14, 1.48]} /><meshBasicMaterial color="#fff3d9" toneMapped={false} /></mesh>
      {[-0.63, -0.42, -0.21, 0, 0.21, 0.42, 0.63].map((y) => <mesh key={y} position={[0, y, 0.035]}><planeGeometry args={[w - 0.14, 0.09]} /><meshBasicMaterial color="#f3dfb8" toneMapped={false} /></mesh>)}
      <mesh position={[0, 0.79, 0.07]} castShadow><boxGeometry args={[w, 0.1, 0.12]} />{cap}</mesh>
    </group>
  );
}

function Pane({ from: [x1, z1, x2, z2] }: { from: Line }) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  const steel = <meshStandardMaterial color="#aeb6c2" roughness={0.45} metalness={0.2} />;
  return (
    <group position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]} rotation-y={-Math.atan2(z2 - z1, x2 - x1)}>
      <mesh position-y={0.7}><boxGeometry args={[length, 1.28, 0.03]} /><meshStandardMaterial color="#d3e9ec" transparent opacity={0.24} roughness={0.08} depthWrite={false} /></mesh>
      {[0.03, 1.35].map((y) => <mesh key={y} position-y={y} castShadow><boxGeometry args={[length + 0.05, 0.05, 0.06]} />{steel}</mesh>)}
      {length > 1 && [-length / 2, length / 2].map((x) => <mesh key={x} position={[x, 0.68, 0]} castShadow><boxGeometry args={[0.05, 1.36, 0.05]} />{steel}</mesh>)}
    </group>
  );
}

function Low({ from: [x1, z1, x2, z2] }: { from: Line }) {
  // Round the edge it's a curb. Between rooms it's a wall.
  const edge = x1 === FLOOR.w || z1 === FLOOR.d || (z1 === 13.3 && x2 > 26) || (z1 === 9.6 && x1 === x2) || (z1 === 9.6 && x2 === FLOOR.w);
  const h = edge ? EDGE : LOW;
  return (
    <group position={[(x1 + x2) / 2, 0, (z1 + z2) / 2]}>
      <mesh position-y={h / 2} castShadow receiveShadow><boxGeometry args={[x2 - x1 + 0.14, h, z2 - z1 + 0.14]} />{white}</mesh>
      <mesh position-y={h + 0.02}><boxGeometry args={[x2 - x1 + 0.18, 0.05, z2 - z1 + 0.18]} />{cap}</mesh>
    </group>
  );
}

function picture(w: number, h: number, paint: (draw: Draw) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [w, h];
  paint(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A town on the glass, as wide as it's told: in ink, or in the colors of a toy box. */
const skyline = (long: number, colors: string[], alpha: number) => picture(Math.round(long * 150), 200, (draw) => {
  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  draw.globalAlpha = alpha;
  draw.lineWidth = 4;
  let wheel = false;
  for (let x = 14; x < long * 150 - 70; ) {
    const [w, h] = [44 + next() * 50, 50 + next() * 110];
    draw.fillStyle = draw.strokeStyle = colors[Math.floor(next() * colors.length)]!;
    const kind = next();
    if (!wheel && x > long * 40) {
      wheel = true;
      // A big wheel.
      draw.beginPath(), draw.arc(x + 42, 130, 40, 0, 7), draw.stroke();
      for (let i = 0; i < 8; i++) draw.beginPath(), draw.moveTo(x + 42, 130), draw.lineTo(x + 42 + Math.cos(i * 0.785) * 40, 130 + Math.sin(i * 0.785) * 40), draw.stroke();
      draw.beginPath(), draw.moveTo(x + 20, 200), draw.lineTo(x + 42, 130), draw.lineTo(x + 64, 200), draw.stroke();
      x += 96;
      continue;
    }
    if (kind < 0.4) draw.beginPath(), draw.arc(x + w / 2, 200 - h, w / 2, Math.PI, 0), draw.fill(), draw.fillRect(x + w / 2 - 2, 200 - h - w / 2 - 18, 4, 20);
    else if (kind < 0.6) draw.beginPath(), draw.moveTo(x, 200 - h), draw.lineTo(x + w / 2, 200 - h - 34), draw.lineTo(x + w, 200 - h), draw.fill();
    draw.fillRect(x, 200 - h, w, h);
    draw.globalCompositeOperation = "destination-out";
    for (let y = 200 - h + 12; y < 186; y += 24) for (let at = x + 9; at < x + w - 10; at += 18) draw.fillRect(at, y, 9, 13);
    draw.globalCompositeOperation = "source-over";
    x += w + 6 + next() * 16;
  }
});

/** A park along the wall: sky, trees, birds, and a road. */
const mural = (long: number, tall: number) => picture(Math.round(long * 150), Math.round(tall * 150), (draw) => {
  const [w, h] = [long * 150, tall * 150];
  const down = draw.createLinearGradient(0, 0, 0, h);
  down.addColorStop(0, "#7cc4f2"), down.addColorStop(1, "#d6f0fb");
  draw.fillStyle = down, draw.fillRect(0, 0, w, h);
  let seed = 5;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const blob = (color: string, x: number, y: number, r: number) => (draw.fillStyle = color, draw.beginPath(), draw.arc(x, y, r, 0, 7), draw.fill());
  for (let x = 60; x < w; x += 200 + next() * 90) for (const [dx, r] of [[-20, 11], [0, 17], [22, 12]] as const) blob("#ffffff", x + dx, 22 + next() * 6, r);
  for (let x = 0; x < w; x += 26) draw.fillStyle = "#b3dcee", draw.fillRect(x, h * 0.42 - next() * 22, 20, 60);
  for (let x = -20; x < w + 40; x += 34) blob(next() > 0.5 ? "#5cb94a" : "#73c75c", x, h * 0.74, 22 + next() * 12);
  draw.fillStyle = "#86d268", draw.fillRect(0, h * 0.7, w, h * 0.14);
  for (let x = 110; x < w; x += 230 + next() * 60) {
    draw.fillStyle = "#8a5f3d", draw.fillRect(x - 4, h * 0.34, 8, h * 0.44);
    for (const [dx, dy, r] of [[-20, 0, 17], [18, 2, 18], [0, -15, 20], [2, 9, 16]] as const) blob("#2f9b56", x + dx, h * 0.33 + dy, r);
    draw.fillStyle = "#f59a23", draw.beginPath(), draw.moveTo(x + 74, 32), draw.lineTo(x + 94, 40), draw.lineTo(x + 76, 50), draw.lineTo(x + 82, 40), draw.fill();
  }
  draw.fillStyle = "#3b4048", draw.fillRect(0, h * 0.84, w, h * 0.16);
  draw.fillStyle = "#ffffff";
  for (let x = 10; x < w; x += 54) draw.fillRect(x, h * 0.91, 28, 4);
});

/** A picture along a line on the floor, standing `tall` from `up`. It reads left to right as the line goes. */
function Along({ line, up, tall, map }: { line: Point[]; up: number; tall: number; map: CanvasTexture }) {
  const geometry = useMemo(() => {
    const far = line.map(([x, z], i) => (i === 0 ? 0 : Math.hypot(x - line[i - 1]![0], z - line[i - 1]![1])));
    const whole = far.reduce((sum, part) => sum + part, 0);
    const [at, uv, corners]: number[][] = [[], [], []];
    let gone = 0;
    line.forEach(([x, z], i) => {
      gone += far[i]!;
      at!.push(x, up, z, x, up + tall, z), uv!.push(gone / whole, 0, gone / whole, 1);
      if (i > 0) corners!.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2, i * 2 + 1, i * 2 - 1);
    });
    const made = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(at!, 3)).setAttribute("uv", new Float32BufferAttribute(uv!, 2)).setIndex(corners!);
    made.computeVertexNormals();
    return made;
  }, [line, up, tall]);
  return <mesh geometry={geometry} renderOrder={1}><meshBasicMaterial map={map} transparent side={DoubleSide} depthWrite={false} /></mesh>;
}
const lengthOf = (line: Point[]) => line.reduce((sum, [x, z], i) => (i === 0 ? 0 : sum + Math.hypot(x - line[i - 1]![0], z - line[i - 1]![1])), 0);

function Town({ line, colors = ["#2c3340"], alpha = 0.62, tall = 0.8 }: { line: Point[]; colors?: string[]; alpha?: number; tall?: number }) {
  const map = useMemo(() => skyline(lengthOf(line), colors, alpha), [line, colors, alpha]);
  return <Along line={line} up={0.06} tall={tall} map={map} />;
}

/** The glass round the reception, from its far end back to where it starts. */
const ROUND: Point[] = [...GLASS.filter(([x1, z1, x2, z2]) => x1 !== x2 && z1 !== z2).map(([x, z]): Point => [x, z])].reverse();
const TOY = ["#3f9b57", "#f3b61f", "#d5303a", "#1c74d9"];
const TOWNS: { line: Point[]; colors?: string[]; alpha?: number; tall?: number }[] = [
  { line: ROUND }, { line: [[21.9, 13.2], [21.9, 9.45]] },
  { line: [[0.1, 5.23], [4.65, 5.23]], colors: TOY, alpha: 0.9, tall: 0.7 },
  { line: [[4.73, 13.1], [4.73, 9.3]], tall: 0.6 }, { line: [[4.73, 9.1], [4.73, 5.3]], tall: 0.6 },
];

function Picture({ at, size: [w, h], colors: [paper, big, small], turn = 0 }: { at: [number, number, number]; size: [number, number]; colors: [string, string, string]; turn?: number }) {
  return (
    <group position={at} rotation-y={turn}>
      <mesh castShadow><boxGeometry args={[w, h, 0.05]} /><meshStandardMaterial color="#25272d" roughness={0.8} /></mesh>
      <mesh position-z={0.027}><planeGeometry args={[w - 0.14, h - 0.14]} /><meshStandardMaterial color={paper} /></mesh>
      <mesh position={[-w * 0.14, -h * 0.1, 0.03]}><planeGeometry args={[w * 0.4, h * 0.42]} /><meshStandardMaterial color={big} /></mesh>
      <mesh position={[w * 0.14, h * 0.08, 0.033]}><planeGeometry args={[w * 0.32, h * 0.3]} /><meshStandardMaterial color={small} /></mesh>
    </group>
  );
}

/** Words on the floor, or with `turn`, standing on a wall. They start at `at`, and are `size` tall. */
function Painted({ text, at: [x, y, z], size, color, upright = false }: { text: string; at: [number, number, number]; size: number; color: string; upright?: boolean }) {
  const { map, ratio } = useMemo(() => lettering(text, color), [text, color]);
  return (
    <mesh position={[x + (size * 1.33 * ratio) / 2, y, z]} rotation-x={upright ? 0 : -Math.PI / 2}>
      <planeGeometry args={[size * 1.33 * ratio, size * 1.33]} />
      <meshBasicMaterial map={map} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** The lit sign over the reception's sofa. What it says is `OFFICE_SIGN`, or the board's name. */
function Sign() {
  const text = document.querySelector<HTMLMetaElement>('meta[name="office-sign"]')?.content || document.title;
  const words = useMemo(() => lettering(text, "#ffffff", "700"), [text]);
  const logo = useMemo(() => picture(256, 256, mark), []);
  const tall = Math.min(0.92, 2.9 / words.ratio);
  const wide = tall * words.ratio;
  return (
    <group position={[14.48, 1.32, 10]} rotation-y={Math.PI / 2}>
      <mesh castShadow><boxGeometry args={[wide + 1.35, 1.14, 0.08]} /><meshStandardMaterial color="#22304a" roughness={0.35} /></mesh>
      {[-0.4, 0.4].map((side) => <mesh key={side} position={[side * wide, -0.9, -0.02]}><boxGeometry args={[0.07, 0.75, 0.05]} />{cap}</mesh>)}
      <mesh position={[-wide / 2 - 0.02, 0, 0.05]}><planeGeometry args={[0.92, 0.92]} /><meshBasicMaterial map={logo} transparent toneMapped={false} /></mesh>
      <mesh position={[0.48, -0.02, 0.05]}><planeGeometry args={[wide, tall]} /><meshBasicMaterial map={words.map} transparent toneMapped={false} /></mesh>
    </group>
  );
}

/** Balloons along the walls, left up since the last party. */
const BALLOONS: [number, number, number][] = [[0.35, 2.35, 0.35], [9.6, 2.4, 0.3], [31.6, 2.35, 0.35], [0.35, 2.4, 13.3]];
function Balloons() {
  return BALLOONS.map(([x, y, z]) => (
    <group key={x + z} position={[x, y, z]}>
      {([["#d5303a", 0, 0.12, 0], ["#1c5fd4", 0.26, -0.08, 0.1], ["#ffffff", 0.04, -0.12, 0.27]] as const).map(([color, dx, dy, dz]) => <mesh key={color} position={[dx, dy, dz]} scale={[1, 1.15, 1]} castShadow><sphereGeometry args={[0.19, 20, 16]} /><meshStandardMaterial color={color} roughness={0.3} /></mesh>)}
      <mesh position={[0.1, -0.5, 0.1]}><cylinderGeometry args={[0.008, 0.008, 0.6]} /><meshStandardMaterial color="#d5303a" /></mesh>
    </group>
  ));
}

const QUARTER = Math.PI / 2;
export function Room() {
  const maps = useMemo(materials, []);
  const park = useMemo(() => mural(8.1, LOW), []);
  const { w, d } = FLOOR;
  return (
    <group>
      {/* Each piece of floor, on the slab the office stands on in the sky. */}
      {FLOORS.map(([x, z, wide, deep]) => (
        <group key={x} position={[x + wide / 2, 0, z + deep / 2]}>
          <mesh position-y={-0.51} receiveShadow><boxGeometry args={[wide + 0.4, 1, deep + 0.4]} /><meshStandardMaterial color="#5d5cf5" roughness={0.7} /></mesh>
          <mesh position-y={-1.3}><boxGeometry args={[wide - 1, 0.6, deep - 1]} /><meshStandardMaterial color="#2c2b6e" roughness={0.8} /></mesh>
        </group>
      ))}
      {FLOORS.map((at) => <Ground key={at.join()} zone={{ id: "", name: "", at, floor: "tile", sign: [0, 0] }} maps={maps} />)}
      <group position-y={0.004}>{ZONES.filter(({ floor }) => floor !== "tile").map((zone) => <Ground key={zone.id} zone={zone} maps={maps} />)}</group>

      <mesh position={[w / 2, WALL / 2, -0.12]} receiveShadow castShadow><boxGeometry args={[w + 0.4, WALL, 0.24]} />{white}</mesh>
      <mesh position={[-0.12, WALL / 2, d / 2]} receiveShadow castShadow><boxGeometry args={[0.24, WALL, d + 0.2]} />{white}</mesh>
      <mesh position={[w / 2, WALL + 0.04, -0.12]}><boxGeometry args={[w + 0.46, 0.08, 0.32]} />{cap}</mesh>
      <mesh position={[-0.12, WALL + 0.04, d / 2]}><boxGeometry args={[0.32, 0.08, d + 0.26]} />{cap}</mesh>
      {[2.6, 8.2, 11.9, 14.1, 22, 24.2, 28.3, 30.6].map((x) => <Window key={x} at={[x, 1.45, 0.02]} />)}
      {[1.9, 7.4, 11.4, 18.9].map((z) => <Window key={z} at={[0.02, 1.45, z]} turn={QUARTER} w={z > 18 ? 1.2 : 2} />)}
      <Picture at={[0.02, 1.55, 14]} size={[0.8, 1]} colors={["#c98a35", "#5b2d1c", "#e8c06a"]} turn={QUARTER} />
      <Picture at={[0.02, 1.55, 17.2]} size={[1, 0.8]} colors={["#f0e2c4", "#1c74d9", "#f2622e"]} turn={QUARTER} />

      {WALLS.map((wall) => <Low key={wall.join()} from={wall} />)}
      <Along line={[[11, 6.49], [19.1, 6.49]]} up={0} tall={LOW} map={park} />
      {GLASS.map((wall) => <Pane key={wall.join()} from={wall} />)}
      {TOWNS.map((town, i) => <Town key={i} {...town} />)}
      <Sign />
      <Balloons />
      {ZONES.map(({ id, name, sign: [x, z], floor, at }) => <Painted key={id} text={name} size={id === "washroom" ? 0.24 : 0.46} at={[x, 0.024, z]} color={floor === "tile" || z > at[1] + at[3] || x < at[0] ? "#7f8898" : "#ffffff"} />)}
      <Painted text={document.title} size={0.95} at={[0.5, -0.5, d + 0.22]} color="#ffffff" upright />
    </group>
  );
}
