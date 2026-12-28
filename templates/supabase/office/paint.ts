import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import { CanvasTexture, Color, type BufferAttribute, Mesh, SRGBColorSpace, type Texture } from "three";

// Kenney's people share one picture of 32 swatches, 8 across and 4 down, each half flat and half
// shaded. A look repaints some of them, for one person, on a copy.

const [ACROSS, DOWN] = [8, 4];

export function repainted(plain: Texture, colors: Record<string, string>): Texture {
  const swatches = Object.entries(colors);
  if (swatches.length === 0) return plain;
  const image = plain.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [image.width, image.height];
  const draw = canvas.getContext("2d")!;
  draw.drawImage(image, 0, 0);
  const [w, h] = [image.width / ACROSS, image.height / DOWN];
  for (const [swatch, color] of swatches) {
    const [x, y] = swatch.split(",").map(Number) as [number, number];
    draw.fillStyle = color;
    draw.fillRect(x * w, y * h, w / 2, h);
    const shade = draw.createLinearGradient(0, y * h, 0, (y + 1) * h);
    shade.addColorStop(0, color);
    shade.addColorStop(1, `#${new Color(color).lerp(new Color("#43285a"), 0.35).getHexString()}`);
    draw.fillStyle = shade;
    draw.fillRect((x + 0.5) * w, y * h, w / 2, h);
  }
  const map = new CanvasTexture(canvas);
  map.flipY = plain.flipY;
  map.colorSpace = SRGBColorSpace;
  return map;
}

/** The swatches a model wears, the most of it first, each with the color it comes in. */
export function useSwatches(url: string): { swatch: string; color: string }[] {
  const { scene } = useGLTF(url, false, false);
  return useMemo(() => {
    const worn = new Map<string, number>();
    let image: (CanvasImageSource & { width: number; height: number }) | null = null;
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      image ??= (object.material as { map?: Texture }).map?.image as typeof image;
      const uv = object.geometry.getAttribute("uv") as BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const swatch = `${Math.min(ACROSS - 1, Math.floor(uv.getX(i) * ACROSS))},${Math.min(DOWN - 1, Math.floor(uv.getY(i) * DOWN))}`;
        worn.set(swatch, (worn.get(swatch) ?? 0) + 1);
      }
    });
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [512, 512];
    const draw = canvas.getContext("2d")!;
    if (image) draw.drawImage(image, 0, 0, 512, 512);
    return [...worn].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([swatch]) => {
      const [x, y] = swatch.split(",").map(Number) as [number, number];
      const [r, g, b] = draw.getImageData((x * 512) / ACROSS + 12, (y * 512) / DOWN + 40, 1, 1).data;
      return { swatch, color: `#${[r, g, b].map((n) => n!.toString(16).padStart(2, "0")).join("")}` };
    });
  }, [scene]);
}
