import { CanvasTexture, SRGBColorSpace } from "three";

/** Words as paint: a picture of them for a floor, a wall, or the side of the building. */
export function lettering(text: string, color: string, style = "italic 800"): { map: CanvasTexture; ratio: number } {
  const canvas = document.createElement("canvas");
  const draw = canvas.getContext("2d")!;
  const font = `${style} 120px "Inter Variable", system-ui, sans-serif`;
  draw.font = font;
  canvas.width = Math.ceil(draw.measureText(text).width) + 40;
  canvas.height = 160;
  draw.font = font;
  draw.fillStyle = color;
  draw.textBaseline = "middle";
  draw.fillText(text, 16, 84);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 16;
  return { map, ratio: canvas.width / canvas.height };
}
