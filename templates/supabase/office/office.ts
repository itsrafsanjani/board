import PartySocket from "partysocket";
import { create } from "zustand";
import { firstLayout, placeOf, type Item, type Point, type Walk } from "./world.ts";
import { now, setClock } from "./clock.ts";
import { CLOSED, type Look, type Someone, type Status, type ToPage, type ToServer } from "./protocol.ts";
import { LOOKS } from "./catalog.ts";
import { groundOf, seatsOf, type Ground, type Seat } from "./routes.ts";

// What this page knows of the office, and the socket it knows it from.

export type Member = { userId: string; email: string; handle: string; role: "admin" | "member" | "viewer" };
export type Given = { member: Member; base: string; boardUrl: string; token: () => Promise<string | null>; call: (path: string, init?: RequestInit) => Promise<Response>; signOut: () => Promise<void> };
export type Bubble = { text: string; until: number };

type Office = {
  link: "connecting" | "in" | "elsewhere" | "out";
  you: string;
  people: Record<string, Someone>;
  items: Item[];
  ground: Ground;
  seats: Seat[];
  /** What people just said, and the emoji they just threw, by who. */
  bubbles: Record<string, Bubble>;
  emotes: { key: number; id: string; emoji: string }[];
  notices: { key: number; text: string }[];
};

const placed = (items: Item[]) => ({ items, ground: groundOf(items), seats: seatsOf(items) });
export const useOffice = create<Office>(() => ({ link: "connecting", you: "", people: {}, ...placed(firstLayout()), bubbles: {}, emotes: [], notices: [] }));
const { getState: office, setState: set } = useOffice;
export { office };

let socket: PartySocket | null = null;
let given: Given;
const heard = new Set<(message: ToPage) => void>();
export const onOffice = (listener: (message: ToPage) => void) => (heard.add(listener), () => void heard.delete(listener));

export const tell = (message: ToServer) => {
  if (socket?.readyState === WebSocket.OPEN && office().link === "in") socket.send(JSON.stringify(message));
};

let keys = 0;
const without = <T>(record: Record<string, T>, id: string) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));

export function say(id: string, text: string, ms = 5000 + text.length * 40): void {
  const bubble = { text, until: now() + ms };
  set((s) => ({ bubbles: { ...s.bubbles, [id]: bubble } }));
  setTimeout(() => set((s) => (s.bubbles[id] === bubble ? { bubbles: without(s.bubbles, id) } : s)), ms);
}
export function notice(text: string): void {
  const key = ++keys;
  set((s) => ({ notices: [...s.notices.slice(-3), { key, text }] }));
  setTimeout(() => set((s) => ({ notices: s.notices.filter((one) => one.key !== key) })), 6000);
}
export function emote(id: string, emoji: string): void {
  const key = ++keys;
  set((s) => ({ emotes: [...s.emotes, { key, id, emoji }] }));
  setTimeout(() => set((s) => ({ emotes: s.emotes.filter((one) => one.key !== key) })), 2600);
}

function hear(message: ToPage): void {
  const change = (id: string, next: Partial<Someone>) => set((s) => (s.people[id] ? { people: { ...s.people, [id]: { ...s.people[id]!, ...next } } } : s));
  switch (message.type) {
    case "welcome":
      setClock(message.now);
      set({ link: "in", you: message.you, people: Object.fromEntries(message.people.map((one) => [one.id, one])), ...(message.items ? placed(message.items) : {}) });
      break;
    case "person":
      set((s) => ({ people: { ...s.people, [message.person.id]: { ...message.person, ...(message.person.id === s.you && s.people[s.you] ? { walk: s.people[s.you]!.walk } : {}) } } }));
      break;
    case "gone":
      set((s) => ({ people: without(s.people, message.id) }));
      break;
    case "walk":
      // You've been on your way since you asked. Everyone else hears it here.
      if (message.id !== office().you) change(message.id, { walk: message.walk });
      break;
    case "say":
      say(message.id, message.text);
      break;
    case "emote":
      emote(message.id, message.emoji);
      break;
    case "items":
      set(placed(message.items));
      break;
    case "refused":
      notice(message.what);
      break;
  }
  for (const listener of heard) listener(message);
}

export function enter(from: Given): void {
  given = from;
  socket = new PartySocket({ host: location.host, party: "office", room: "main" });
  const hello = async () => {
    const token = await given.token();
    if (token === null) return set({ link: "out" });
    socket?.send(JSON.stringify({ type: "hello", token } satisfies ToServer));
  };
  let refused = 0;
  socket.addEventListener("open", () => void hello());
  socket.addEventListener("message", (event) => {
    refused = 0;
    hear(JSON.parse(String(event.data)) as ToPage);
  });
  socket.addEventListener("close", (event) => {
    if (event.code === CLOSED.elsewhere) return socket?.close(), set({ link: "elsewhere" });
    // A session that ran out while the lid was shut is refused once, and the next one is new.
    if (event.code === CLOSED.unauthorized && ++refused > 2) return socket?.close(), set({ link: "out" });
    if (office().link === "in") set({ link: "connecting" });
  });
  setInterval(() => void (office().link === "in" && hello()), 4 * 60_000);
}

export const you = (): Someone | undefined => office().people[office().you];
export const whereIs = (walk: Walk): Point => placeOf(walk, now()).at;

export function go(way: Pick<Walk, "path" | "sit">): void {
  const me = you();
  if (!me) return;
  set((s) => ({ people: { ...s.people, [me.id]: { ...me, walk: { ...way, at: now() } } } }));
  tell({ type: "walk", ...way });
}
export const setStatus = (status: Status, note: string) => tell({ type: "status", status, note });
export const setLook = (look: Look) => tell({ type: "look", look });
/** Everyone on the board, for an admin giving out desks. */
export async function membersOf(): Promise<{ userId: string; handle: string }[]> {
  const response = await given.call("/-/members").catch(() => null);
  return response?.ok ? ((await response.json()) as { members: Member[] }).members : [];
}
export async function saveLayout(items: Item[]): Promise<void> {
  const token = await given.token();
  if (token) tell({ type: "layout", items, token });
}

/** Everyone who hasn't picked a look gets one of their own, the same in every browser. */
export function modelOf({ id, look }: Pick<Someone, "id" | "look">): string {
  if ((LOOKS as readonly string[]).includes(look.model)) return look.model;
  let sum = 0;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0;
  return LOOKS[sum % LOOKS.length]!;
}
