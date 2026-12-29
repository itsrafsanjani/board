import type { Point } from "./world.ts";

// What the office can be furnished with, each made of models from Kenney's Furniture Kit.
// A part is [model, x, y, z, degrees], from the piece's middle. `size` is the floor it takes up.

type Part = [model: string, x: number, y: number, z: number, degrees?: number];
export type Kind = {
  name: string;
  parts: Part[];
  size: [w: number, d: number];
  /** People walk over it: a rug, say. */
  flat?: boolean;
  /** Where people sit, and the way they face, in degrees. */
  seats?: [...Point, number][];
  /** Cloth in the piece's own color. */
  cloth?: string;
};

export const CATALOG: Record<string, Kind> = {
  desk: { name: "Desk", size: [1.5, 0.95], cloth: "#b3b7ea", seats: [[0, 0.66, 180]], parts: [["desk", 0, 0, 0, 180], ["computerScreen", 0, 0.57, -0.22, 0], ["computerKeyboard", 0, 0.57, 0.12, 0], ["computerMouse", 0.36, 0.57, 0.12, 0], ["chairDesk", 0, 0, 0.72, 180]] },
  bench: { name: "Agent's bench", size: [1.5, 0.95], cloth: "#3dd6a3", seats: [[0, 0.66, 180]], parts: [["desk", 0, 0, 0, 180], ["laptop", 0, 0.57, 0, 0], ["books", 0.42, 0.57, -0.1, 20], ["stoolBarSquare", 0, 0, 0.72, 0]] },
  meeting: { name: "Meeting table", size: [3.4, 1.5], cloth: "#ffb03a", seats: [[-1.1, 0.96, 180], [0, 0.96, 180], [1.1, 0.96, 180], [-1.1, -0.96, 0], [0, -0.96, 0], [1.1, -0.96, 0]], parts: [["table", -0.8, 0, 0], ["table", 0.8, 0, 0], ["chairCushion", -1.1, 0, 1.05, 180], ["chairCushion", 0, 0, 1.05, 180], ["chairCushion", 1.1, 0, 1.05, 180], ["chairCushion", -1.1, 0, -1.05, 0], ["chairCushion", 0, 0, -1.05, 0], ["chairCushion", 1.1, 0, -1.05, 0], ["laptop", 0.7, 0.47, 0.2, 0], ["plantSmall1", 0, 0.47, 0]] },
  cafe: { name: "Café table", size: [1, 1], cloth: "#ffb03a", seats: [[0, 0.74, 180], [0, -0.74, 0]], parts: [["tableRound", 0, 0, 0], ["chairRounded", 0, 0, 0.83, 0], ["chairRounded", 0, 0, -0.83, 180]] },
  sofa: { name: "Sofa", size: [1.95, 1.6], cloth: "#5d5cf5", seats: [[-0.41, -0.2, 0], [0.42, 0.55, 0]], parts: [["loungeSofaLong", 0, 0, 0], ["pillowBlue", 0.42, 0.37, -0.42, 0]] },
  armchair: { name: "Armchair", size: [0.96, 0.84], cloth: "#3cc99a", seats: [[0, 0.13, 0]], parts: [["loungeChair", 0, 0, 0]] },
  coffeetable: { name: "Coffee table", size: [1.2, 0.7], parts: [["tableCoffee", 0, 0, 0], ["books", 0.2, 0.33, 0, 15]] },
  bookcase: { name: "Bookcase", size: [0.7, 0.4], parts: [["bookcaseOpen", 0, 0, 0], ["books", 0, 0.12, 0], ["books", 0, 0.55, 0, 180], ["books", 0, 0.98, 0]] },
  screen: { name: "Wall screen", size: [1.6, 0.4], parts: [["cabinetTelevision", 0, 0, 0], ["televisionModern", 0, 0.42, 0]] },
  tv: { name: "TV stand", size: [1.6, 0.4], parts: [["cabinetTelevisionDoors", 0, 0, 0], ["televisionVintage", 0, 0.42, 0], ["speakerSmall", 0.55, 0.42, 0]] },
  plant: { name: "Tall plant", size: [0.5, 0.5], parts: [["pottedPlant", 0, 0, 0]] },
  lowplant: { name: "Planter", size: [0.5, 0.5], parts: [["sideTable", 0, 0, 0], ["plantSmall3", 0, 0.55, 0]] },
  lamp: { name: "Floor lamp", size: [0.4, 0.4], parts: [["lampRoundFloor", 0, 0, 0]] },
  counter: { name: "Kitchen counter", size: [0.65, 0.7], parts: [["kitchenCabinet", 0, 0, 0], ["toaster", 0, 0.67, 0]] },
  coffee: { name: "Coffee machine", size: [0.65, 0.7], parts: [["kitchenCabinetDrawer", 0, 0, 0], ["kitchenCoffeeMachine", 0, 0.67, 0]] },
  sink: { name: "Sink", size: [0.65, 0.7], parts: [["kitchenSink", 0, 0, 0]] },
  fridge: { name: "Fridge", size: [0.7, 0.7], parts: [["kitchenFridge", 0, 0, 0]] },
  rug: { name: "Rug", size: [2, 1.4], flat: true, cloth: "#c9c8fb", parts: [["rugRounded", 0, 0, 0]] },
  bear: { name: "Teddy bear", size: [0.5, 0.5], parts: [["bear", 0, 0, 0]] },
};

/** Every model the catalog is made of. */
export const MODELS = [...new Set(Object.values(CATALOG).flatMap(({ parts }) => parts.map(([model]) => model)))];
export const LOOKS = ["female-a", "female-b", "female-c", "female-d", "female-e", "female-f", "male-a", "male-b", "male-c", "male-d", "male-e", "male-f", "male-g", "worker"] as const;
