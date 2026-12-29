import { OrthographicCamera, useGLTF } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { X } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { LOOKS } from "./catalog.ts";
import { now } from "./clock.ts";
import { modelOf, setLook } from "./office.ts";
import { useSwatches } from "./paint.ts";
import { Person } from "./Person.tsx";
import { usePortrait } from "./portraits.ts";
import type { Someone } from "./protocol.ts";

const COLORS = ["#f4d3bb", "#e8a37c", "#b06a45", "#6b4030", "#2d2a35", "#7a4a2b", "#c0603a", "#f0b64a", "#f5efe6", "#d9575a", "#ee8fb0", "#8c6fd0", "#4f83d6", "#5fc0c9", "#4fa070", "#9aa0b0"];

function Swatches({ url, colors, chosen, choose }: { url: string; colors: Record<string, string>; chosen: string | null; choose: (swatch: string) => void }) {
  return useSwatches(url).map(({ swatch, color }, i) => (
    <button type="button" key={swatch} className={`swatch${chosen === swatch ? " on" : ""}`} style={{ background: colors[swatch] ?? color }} aria-label={`Color ${i + 1}`} onClick={() => choose(swatch)} />
  ));
}

function Portrait({ url }: { url: string }) {
  const picture = usePortrait(url);
  return <span className="face">{picture && <img alt="" src={picture} />}</span>;
}

/** Choosing who you are here: one of Kenney's people, in your own colors. */
export function Designer({ me, base, close }: { me: Someone; base: string; close: () => void }) {
  const [model, setModel] = useState(modelOf(me));
  const [colors, setColors] = useState(me.look.colors);
  const [chosen, setChosen] = useState<string | null>(null);
  const walk = useMemo(() => ({ path: [[0, 0]] as [number, number][], at: now(), sit: Math.PI / 5 }), []);
  const url = `${base}/models/people/${model}.glb`;
  return (
    <div className="card designer">
      <button type="button" className="close" aria-label="Close" onClick={close}><X size={16} /></button>
      <h2>Your character</h2>
      <div className="stage">
        <Canvas dpr={[1, 2]}>
          <OrthographicCamera makeDefault position={[0, 2.2, 6]} zoom={150} onUpdate={(camera) => camera.lookAt(0, 0.47, 0)} />
          <hemisphereLight args={["#f4f7ff", "#c4bfe8", 2.4]} /><directionalLight position={[3, 5, 4]} intensity={2} color="#fff1d8" />
          <Suspense fallback={null}><Person key={model} look={model} colors={colors} walk={walk} standing /></Suspense>
        </Canvas>
      </div>
      <div className="looks">{LOOKS.map((look) => <button type="button" key={look} className={look === model ? "on" : ""} aria-label={look} onClick={() => (setModel(look), setColors({}), setChosen(null), useGLTF.preload(`${base}/models/people/${look}.glb`, false, false))}><Portrait url={`${base}/models/people/${look}.glb`} /></button>)}</div>
      <p>Pick one of its colors, then a new one for it.</p>
      <div className="swatches"><Suspense fallback={null}><Swatches url={url} colors={colors} chosen={chosen} choose={setChosen} /></Suspense></div>
      <div className={`palette${chosen ? "" : " off"}`}>{COLORS.map((color) => <button type="button" key={color} disabled={!chosen} style={{ background: color }} aria-label={color} onClick={() => chosen && setColors({ ...colors, [chosen]: color })} />)}</div>
      <footer><button type="button" onClick={() => (setColors({}), setChosen(null))}>Original colors</button><button type="button" className="main" onClick={() => (setLook({ model, colors }), close())}>Wear it</button></footer>
    </div>
  );
}
