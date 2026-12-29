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

/** A mark for the sign: three bands, blue, green and red, each over the next. Drawn 256 across. */
export function mark(draw: CanvasRenderingContext2D): void {
  draw.translate(128, 132);
  const band = (from: string, to: string) => {
    const along = draw.createLinearGradient(-70, -90, 70, -10);
    along.addColorStop(0, from), along.addColorStop(1, to);
    draw.strokeStyle = along;
    draw.lineWidth = 44;
    draw.lineCap = "round";
    draw.beginPath();
    draw.moveTo(-58, -36), draw.bezierCurveTo(-34, -96, 62, -92, 62, -36), draw.quadraticCurveTo(62, -8, 46, 20);
    draw.stroke();
  };
  for (const [from, to] of [["#1a56c8", "#5bb4f5"], ["#c4212c", "#f58a2a"], ["#2b9b3c", "#a8d832"]] as const) band(from, to), draw.rotate((Math.PI * 2) / 3);
}
