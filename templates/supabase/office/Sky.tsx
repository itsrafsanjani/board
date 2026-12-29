import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { BufferGeometry, CanvasTexture, Float32BufferAttribute, type Group, IcosahedronGeometry, Matrix4, SRGBColorSpace, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FLOOR } from "./world.ts";

// Where the office is: up among the clouds, with a paper plane that comes by.

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The sky, from high up to the haze below. */
export function useSky(): CanvasTexture {
  return useMemo(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [4, 512];
    const draw = canvas.getContext("2d")!;
    const down = draw.createLinearGradient(0, 0, 0, 512);
    for (const [at, color] of [[0, "#9db8ff"], [0.45, "#c3d5ff"], [1, "#eef2ff"]] as const) down.addColorStop(at, color);
    draw.fillStyle = down;
    draw.fillRect(0, 0, 4, 512);
    const sky = new CanvasTexture(canvas);
    sky.colorSpace = SRGBColorSpace;
    return sky;
  }, []);
}

/** One cloud: a few lumps on a flat bottom. */
function lumps(seed: number): BufferGeometry {
  let next = seed;
  const chance = () => (next = (next * 16807) % 2147483647) / 2147483647;
  const wide = 3 + Math.floor(chance() * 3);
  return mergeGeometries(Array.from({ length: wide }, (_, i) => {
    const middle = 1 - Math.abs(i - (wide - 1) / 2) / wide;
    const size = 0.9 + middle * 1.5 + chance() * 0.5;
    return new IcosahedronGeometry(size, 3).applyMatrix4(new Matrix4().makeScale(1, 0.72, 1)).applyMatrix4(new Matrix4().makeTranslation((i - (wide - 1) / 2) * 1.7, size * 0.35, (chance() - 0.5) * 1.6));
  }));
}

// Round the edges and under them, where the building doesn't hide them: x, height, z, and size.
const CLOUDS: [number, number, number, number][] = [[-6, -8, 16, 0.8], [2, -10, 25, 1.15], [13, -9, 26, 0.7], [23, -11, 29, 1.2], [35, -9, 19, 0.85], [39, -8, 6, 1.1], [36, -4, -6, 0.6], [-10, -6, 4, 0.7], [-13, -13, 21, 1.5], [10, -15, 38, 1.7], [47, -14, 24, 1.6], [4, 2, -13, 0.7], [17, 0, -9, 0.6], [25, 1, -8, 0.85], [-12, 1, 3, 0.7], [33, -3, 5, 0.75], [34, -2, -3, 0.5], [-7, -3, 12, 0.6]];

export function Sky() {
  const clouds = useMemo(() => CLOUDS.map((_, i) => lumps(i * 977 + 13)), []);
  const drift = useRef<Group>(null);
  const plane = useRef<Group>(null);
  // A sheet folded four ways: two wings, and the keel between them.
  const paper = useMemo(() => {
    const [nose, left, right, tail, keel] = [[0, 0, 1], [-0.62, 0.1, -0.75], [0.62, 0.1, -0.75], [0, 0, -0.55], [0, -0.32, -0.7]];
    const made = new BufferGeometry().setAttribute("position", new Float32BufferAttribute([nose, tail, left, nose, right, tail, nose, keel, tail].flat() as number[], 3));
    made.computeVertexNormals();
    return made;
  }, []);
  const ahead = useMemo(() => new Vector3(), []);
  useFrame(({ clock: { elapsedTime: time } }) => {
    if (still) return;
    drift.current?.children.forEach((cloud, i) => (cloud.position.x = CLOUDS[i]![0] + Math.sin(time * 0.03 + i * 1.7) * 2.2));
    // Once round takes most of a minute.
    const round = (angle: number) => ahead.set(FLOOR.w / 2 + Math.cos(angle) * 21, 5.2 + Math.sin(angle * 2) * 1.4, FLOOR.d / 2 + Math.sin(angle) * 16);
    plane.current?.position.copy(round(time * 0.13));
    plane.current?.lookAt(round(time * 0.13 + 0.05));
    plane.current?.rotateZ(-0.35);
  });
  return (
    <>
      <group ref={drift}>
        {CLOUDS.map(([x, y, z, size], i) => <mesh key={i} geometry={clouds[i]!} position={[x, y, z]} scale={size} rotation-y={i}><meshStandardMaterial color="#ffffff" emissive="#b9c6ff" emissiveIntensity={0.3} roughness={1} /></mesh>)}
      </group>
      <group ref={plane} position={[FLOOR.w + 3, 6, 2]}><mesh geometry={paper} castShadow><meshStandardMaterial color="#ffffff" emissive="#8f8fff" emissiveIntensity={0.18} side={2} flatShading /></mesh></group>
    </>
  );
}
