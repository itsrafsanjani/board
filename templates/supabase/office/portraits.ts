import { useEffect, useState } from "react";
import { Box3, DirectionalLight, HemisphereLight, Mesh, type MeshStandardMaterial, OrthographicCamera, Scene, type Texture, WebGLRenderer } from "three";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { repainted } from "./paint.ts";

// A picture of someone's face, taken from their own character in its own colors.

const taken = new Map<string, Promise<string>>();
const loader = new GLTFLoader();
let studio: { renderer: WebGLRenderer; scene: Scene; camera: OrthographicCamera } | null = null;

function open() {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(192, 192, false);
  const scene = new Scene();
  const sun = new DirectionalLight("#fff4e0", 2.2);
  sun.position.set(2, 3, 4);
  scene.add(new HemisphereLight("#f3f6ff", "#c9c4ea", 2.3), sun);
  const camera = new OrthographicCamera(-0.27, 0.27, 0.27, -0.27, 0.1, 10);
  camera.position.set(1.1, 0.95, 2.4);
  camera.lookAt(0, 0.5, 0);
  return { renderer, scene, camera };
}

async function take(url: string, colors: Record<string, string>): Promise<string> {
  const { scene: model } = (await loader.loadAsync(url)) as GLTF;
  const { renderer, scene, camera } = (studio ??= open());
  const body = clone(model);
  const maps: Texture[] = [];
  body.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const material = (object.material = (object.material as MeshStandardMaterial).clone());
    if (material.map) maps.push((material.map = repainted(material.map, colors)));
    material.roughness = 0.85;
  });
  // The top of the head in the same place, whatever's on it.
  body.position.y = Math.min(0, 0.74 - new Box3().setFromObject(body).max.y);
  scene.add(body);
  renderer.render(scene, camera);
  const picture = renderer.domElement.toDataURL();
  scene.remove(body);
  if (Object.keys(colors).length > 0) maps.forEach((map) => map.dispose());
  return picture;
}

export function usePortrait(url: string, colors: Record<string, string> = {}): string | null {
  const key = `${url} ${JSON.stringify(colors)}`;
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    if (!taken.has(key)) taken.set(key, take(url, colors));
    void taken.get(key)!.then((made) => here && setPicture(made), () => taken.delete(key));
    return () => void (here = false);
    // The key says both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return picture;
}
