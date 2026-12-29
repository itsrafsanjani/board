import { CameraControls, OrthographicCamera } from "@react-three/drei";
import { Canvas, type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { EffectComposer, N8AO, SMAA } from "@react-three/postprocessing";
import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { NeutralToneMapping, PCFShadowMap } from "three";
import { useFurniture } from "./furniture.ts";
import { useEditor, useShown } from "./Editor.tsx";
import { Room } from "./Room.tsx";
import { Sky, useSky } from "./Sky.tsx";
import { FLOOR, placeOf, type Item, type Point, type Walk } from "./world.ts";
import { now } from "./clock.ts";

const TILT = Math.PI / 3.35;
/** From the middle of what it looks at to the camera. */
const AWAY = 60;
const [SIDE, UP] = [(Math.sin(TILT) * AWAY) / Math.SQRT2, Math.cos(TILT) * AWAY];

function Furnished({ items }: { items: Item[] }) {
  const { solid, glow } = useFurniture(useShown(items));
  useEffect(() => () => { solid?.dispose(); glow?.dispose(); }, [solid, glow]);
  return (
    <>
      {solid && <mesh geometry={solid} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={0.82} /></mesh>}
      {glow && <mesh geometry={glow}><meshBasicMaterial vertexColors toneMapped={false} /></mesh>}
    </>
  );
}

/** Looks at the office from one corner, always. Dragging looks around, and walking brings you back into view. */
function View({ follow }: { follow: Walk | null }) {
  // A piece being moved doesn't take the view with it.
  const still = useEditor((s) => s.held !== null);
  // The controls are made again once the camera is, so the ones in use are asked for, not kept.
  const view = useThree((state) => state.controls) as unknown as CameraControls | null;
  const free = useRef(false);
  useEffect(() => {
    if (!view) return;
    const [x, z] = follow ? placeOf(follow, now()).at : [FLOOR.w / 2, FLOOR.d / 2];
    void view.setLookAt(x + SIDE, UP, z + SIDE, x, 0, z, false);
    const let_go = () => void (free.current = true);
    view.addEventListener("controlstart", let_go);
    return () => view.removeEventListener("controlstart", let_go);
    // Only as it opens: from there the frames below keep up with you.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  useEffect(() => void (free.current = false), [follow]);
  useFrame(() => {
    if (!follow || free.current) return;
    const { at: [x, z] } = placeOf(follow, now());
    void view?.moveTo(x, 0, z, true);
  });
  // camera-controls' own numbers: left drag and one finger move the view, the wheel and two fingers zoom.
  return <CameraControls makeDefault enabled={!still} minPolarAngle={TILT} maxPolarAngle={TILT} minAzimuthAngle={Math.PI / 4} maxAzimuthAngle={Math.PI / 4} minZoom={16} maxZoom={110} smoothTime={0.28} mouseButtons={{ left: 4, right: 4, middle: 32, wheel: 32 }} touches={{ one: 128, two: 65536, three: 0 }} />;
}

/** The sky behind everything, still while the view moves. */
function Heaven() {
  return <primitive attach="background" object={useSky()} />;
}

/** Where a click passes over the floor on its way down, from the top of a chair's back to its feet: the view is at a slant, so what's under the pointer isn't where it lands. */
const passes = ({ ray: { origin, direction } }: ThreeEvent<PointerEvent | MouseEvent>): Point[] =>
  [0, 0.2, 0.4, 0.6, 0.8].map((height) => {
    const far = (height - origin.y) / direction.y;
    return [origin.x + direction.x * far, origin.z + direction.z * far];
  });

export function Scene({ items, follow, onFloor, onHover, children, fine = true }: { items: Item[]; follow: Walk | null; onFloor?: ((at: Point, over: Point[]) => void) | undefined; onHover?: ((over: Point[]) => void) | undefined; children?: ReactNode; fine?: boolean }) {
  return (
    <Canvas shadows={{ type: PCFShadowMap }} dpr={[1, 2]} gl={{ antialias: !fine, toneMapping: NeutralToneMapping, toneMappingExposure: 1.02 }}>
      <Heaven />
      <OrthographicCamera makeDefault zoom={Math.max(26, Math.min(innerWidth / 34, 52))} near={0.1} far={160} position={[SIDE, UP, SIDE]} />
      <View follow={follow} />
      <hemisphereLight args={["#f4f7ff", "#c4bfe8", 1.95]} />
      <directionalLight position={[FLOOR.w / 2 + 12, 24, FLOOR.d / 2 + 5]} color="#fff1d8" intensity={2.15} castShadow shadow-mapSize={[4096, 4096]} shadow-bias={-0.0004} shadow-normalBias={0.03} shadow-radius={5}>
        <orthographicCamera attach="shadow-camera" args={[-22, 22, 20, -20, 1, 70]} />
      </directionalLight>
      <directionalLight position={[-8, 12, 26]} color="#c9d4ff" intensity={0.55} />
      <Suspense fallback={null}>
        <Sky />
        <Room />
        <Furnished items={items} />
        {children}
      </Suspense>
      <mesh position={[FLOOR.w / 2, 0.02, FLOOR.d / 2]} rotation-x={-Math.PI / 2} visible={false} onClick={onFloor && ((event) => event.delta < 6 && onFloor([event.point.x, event.point.z], passes(event)))} onPointerMove={onHover && ((event) => onHover(passes(event)))}>
        <planeGeometry args={[FLOOR.w, FLOOR.d]} />
      </mesh>
      {fine && <EffectComposer multisampling={0}><N8AO aoRadius={0.7} intensity={2} distanceFalloff={0.6} color="#211d5e" halfRes /><SMAA /></EffectComposer>}
    </Canvas>
  );
}
