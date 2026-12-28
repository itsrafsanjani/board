import { Html, useAnimations, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { type Group, Mesh, type MeshStandardMaterial } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { placeOf, type Walk } from "./world.ts";
import { now } from "./clock.ts";

const base = document.querySelector<HTMLMetaElement>('meta[name="inspect-base"]')?.content ?? "";
const url = (look: string) => `${base}/models/people/${look}.glb`;
const SIZE = 1.25;
export type Gesture = "idle" | "emote-yes" | "emote-no" | "jump" | "interact-right" | "pick-up";

/** One of Kenney's people, walking where `walk` says. `gesture` plays while they stand. */
export function Person({ look, walk, gesture = "idle", dim = false, tag, onClick, height = 1.12 }: { look: string; walk: Walk; gesture?: Gesture; dim?: boolean; tag?: ReactNode; onClick?: () => void; height?: number }) {
  const group = useRef<Group>(null);
  const { scene, animations } = useGLTF(url(look), false);
  const body = useMemo(() => {
    const copy = clone(scene);
    copy.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.castShadow = true;
      // An arm swung out of its box would vanish at the edge of the view.
      object.frustumCulled = false;
      object.material = (object.material as MeshStandardMaterial).clone();
    });
    return copy;
  }, [scene]);
  useEffect(() => {
    body.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const material = object.material as MeshStandardMaterial;
      material.transparent = dim;
      material.opacity = dim ? 0.45 : 1;
      material.roughness = 0.85;
    });
  }, [body, dim]);

  const { actions } = useAnimations(animations, group);
  const playing = useRef("");
  const facing = useRef(0);
  useFrame((_, delta) => {
    const here = group.current;
    if (!here) return;
    const { at, facing: wanted, moving } = placeOf(walk, now());
    here.position.set(at[0], !moving && walk.sit !== undefined ? 0.13 : 0, at[1]);
    if (wanted !== null) {
      const turn = Math.atan2(Math.sin(wanted - facing.current), Math.cos(wanted - facing.current));
      facing.current += turn * Math.min(1, delta * 12);
      here.rotation.y = facing.current;
    }
    const name = moving ? "sprint" : gesture !== "idle" ? gesture : walk.sit !== undefined ? "sit" : "idle";
    if (name === playing.current) return;
    actions[playing.current]?.fadeOut(0.18);
    actions[name]?.reset().fadeIn(0.18).play();
    playing.current = name;
  });

  return (
    <group ref={group} onClick={onClick && ((event) => { event.stopPropagation(); if (event.delta < 6) onClick(); })}>
      <primitive object={body} scale={SIZE} />
      {tag && <Html position={[0, height, 0]} center zIndexRange={[20, 0]} pointerEvents="none">{tag}</Html>}
    </group>
  );
}
