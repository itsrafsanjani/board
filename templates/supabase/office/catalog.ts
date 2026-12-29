import type { Point } from "./world.ts";

// What the office can be furnished with, each made of models from Kenney's Furniture Kit, or of our own
// for what the kit doesn't have: those start with @, and are in own.ts.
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
  desk: { name: "Desk", size: [1.4, 0.7], cloth: "#2b2d33", seats: [[0, 0.52, 180]], parts: [["@worktop", 0, 0, 0], ["computerScreen", 0, 0.57, -0.14, 0], ["computerKeyboard", 0, 0.57, 0.14, 0], ["computerMouse", 0.36, 0.57, 0.14, 0], ["@bottle", -0.52, 0.57, -0.08], ["chairDesk", 0, 0, 0.58, 180]] },
  bench: { name: "Agent's bench", size: [1.4, 0.7], cloth: "#58b947", seats: [[0, 0.52, 180]], parts: [["@worktop", 0, 0, 0], ["laptop", 0, 0.57, 0, 0], ["books", 0.48, 0.57, -0.1, 20], ["stoolBarSquare", 0, 0, 0.58, 0]] },
  bigdesk: { name: "Office desk", size: [2, 0.9], cloth: "#2b2d33", seats: [[0, 0.62, 180], [-0.5, -0.62, 0], [0.5, -0.62, 0]], parts: [["@bigtop", 0, 0, 0], ["computerScreen", 0.1, 0.57, 0, 0], ["computerKeyboard", 0.1, 0.57, 0.26, 0], ["plantSmall1", -0.75, 0.57, 0], ["chairDesk", 0, 0, 0.68, 180], ["chairDesk", -0.5, 0, -0.68, 0], ["chairDesk", 0.5, 0, -0.68, 0]] },
  hrdesk: { name: "Small office desk", size: [2, 0.9], cloth: "#d5303a", seats: [[0, 0.62, 180]], parts: [["@bigtop", 0, 0, 0], ["computerScreen", 0.1, 0.57, 0, 0], ["computerKeyboard", 0.1, 0.57, 0.26, 0], ["books", 0.75, 0.57, 0, 20], ["chairDesk", 0, 0, 0.68, 180]] },
  reception: { name: "Reception desk", size: [2.9, 1], cloth: "#58b947", seats: [[0, 0.85, 180]], parts: [["@counter", 0, 0, 0], ["laptop", 0.1, 0.8, 0.1, 0], ["chairDesk", 0, 0, 0.91, 180]] },
  meeting: { name: "Meeting table", size: [3.4, 1.4], cloth: "#d5303a", seats: [[-1.1, 0.88, 180], [0, 0.88, 180], [1.1, 0.88, 180], [-1.1, -0.88, 0], [0, -0.88, 0], [1.1, -0.88, 0]], parts: [["@longtop", 0, 0, 0], ["chairDesk", -1.1, 0, 0.94, 180], ["chairDesk", 0, 0, 0.94, 180], ["chairDesk", 1.1, 0, 0.94, 180], ["chairDesk", -1.1, 0, -0.94, 0], ["chairDesk", 0, 0, -0.94, 0], ["chairDesk", 1.1, 0, -0.94, 0], ["laptop", 0.8, 0.57, 0.2, 0], ["plantSmall1", 0, 0.57, 0]] },
  tennis: { name: "Table tennis", size: [3.4, 1.9], parts: [["@tennis", 0, 0, 0]] },
  beanbag: { name: "Bean bag", size: [0.9, 0.9], cloth: "#f2622e", seats: [[0, 0.06, 0]], parts: [["@beanbag", 0, 0, 0]] },
  beanbagblack: { name: "Black bean bag", size: [0.9, 0.9], cloth: "#2b2d33", seats: [[0, 0.06, 0]], parts: [["@beanbag", 0, 0, 0]] },
  pouf: { name: "Pouf", size: [0.55, 0.55], seats: [[0, 0, 0]], parts: [["@pouf", 0, 0, 0]] },
  partition: { name: "Planter wall", size: [1.7, 0.5], parts: [["@partition", 0, 0, 0], ["@bush", -0.52, 0.74, 0], ["@fern", 0.02, 0.74, 0], ["@bush", 0.54, 0.74, 0, 150]] },
  palm: { name: "Palm in a crate", size: [0.6, 0.6], parts: [["@palm", 0, 0, 0]] },
  shelves: { name: "Bookshelf", size: [2.2, 0.45], parts: [["@shelves", 0, 0, 0], ["books", -0.6, 0.84, 0], ["books", 0.35, 0.84, 0, 180], ["books", -0.2, 1.3, 0], ["books", 0.65, 1.3, 0, 180], ["books", -0.65, 1.76, 0, 180], ["books", 0.2, 1.76, 0]] },
  awards: { name: "Award shelf", size: [2.9, 0.42], parts: [["@awards", 0, 0, 0]] },
  booth: { name: "Phone booth", size: [1, 1], parts: [["@booth", 0, 0, 0]] },
  monitor: { name: "Big monitor", size: [1.8, 0.2], parts: [["@monitor", 0, 0, 0]] },
  aquarium: { name: "Aquarium", size: [1.2, 0.5], parts: [["@aquarium", 0, 0, 0]] },
  lectern: { name: "Lectern", size: [0.6, 0.45], parts: [["@lectern", 0, 0, 0]] },
  fan: { name: "Fan", size: [0.5, 0.5], parts: [["@fan", 0, 0, 0]] },
  rack: { name: "Empty server rack", size: [0.7, 0.6], parts: [["@rack", 0, 0, 0]] },
  toilet: { name: "Toilet", size: [0.6, 0.8], parts: [["toilet", 0, 0, 0]] },
  cafe: { name: "Café table", size: [1, 1], cloth: "#d5303a", seats: [[0, 0.74, 180], [0, -0.74, 0]], parts: [["tableRound", 0, 0, 0], ["chairRounded", 0, 0, 0.83, 0], ["chairRounded", 0, 0, -0.83, 180]] },
  sofa: { name: "Sofa", size: [1.95, 0.84], cloth: "#25272d", seats: [[-0.41, 0.13, 0], [0.41, 0.13, 0]], parts: [["loungeSofa", 0, 0, 0]] },
  armchair: { name: "Armchair", size: [0.96, 0.84], cloth: "#25272d", seats: [[0, 0.13, 0]], parts: [["loungeChair", 0, 0, 0]] },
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
  rug: { name: "Rug", size: [2, 1.4], flat: true, cloth: "#4a4d55", parts: [["rugRounded", 0, 0, 0]] },
  bear: { name: "Teddy bear", size: [0.5, 0.5], parts: [["bear", 0, 0, 0]] },
};

/** Every model the catalog takes from the kit. */
export const MODELS = [...new Set(Object.values(CATALOG).flatMap(({ parts }) => parts.map(([model]) => model)))].filter((model) => !model.startsWith("@"));
export const LOOKS = ["female-a", "female-b", "female-c", "female-d", "female-e", "female-f", "male-a", "male-b", "male-c", "male-d", "male-e", "male-f", "male-g", "worker"] as const;
