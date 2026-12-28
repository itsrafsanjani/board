import type { Item, Point, Walk } from "./world.ts";

// What the page and the office's server say to each other, as JSON, over one socket.

export type Status = "available" | "busy" | "focus";
export const STATUSES: readonly Status[] = ["available", "busy", "focus"];
/** A model of Kenney's, and swatches of its palette repainted: `{ "4,2": "#aa3355" }` is the fifth of the third row. */
export type Look = { model: string; colors: Record<string, string> };
export type Someone = { id: string; handle: string; role: "admin" | "member" | "viewer"; look: Look; status: Status; note: string; walk: Walk };

export type ToServer =
  /** First, and again every few minutes: a session of the board's. Nothing is answered before it. */
  | { type: "hello"; token: string }
  | { type: "walk"; path: Point[]; sit?: number }
  | { type: "status"; status: Status; note: string }
  | { type: "look"; look: Look }
  | { type: "emote"; emoji: string }
  | { type: "say"; text: string }
  | { type: "wave"; to: string }
  /** A call's set-up, for someone within earshot. */
  | { type: "signal"; to: string; data: unknown }
  /** An admin's new layout, with a session to check they still are one. */
  | { type: "layout"; items: Item[]; token: string };

export type ToPage =
  | { type: "welcome"; you: string; now: number; people: Someone[]; items: Item[] | null }
  | { type: "person"; person: Someone }
  | { type: "gone"; id: string }
  | { type: "walk"; id: string; walk: Walk }
  | { type: "emote"; id: string; emoji: string }
  | { type: "say"; id: string; text: string }
  | { type: "wave"; id: string }
  | { type: "signal"; from: string; data: unknown }
  | { type: "items"; items: Item[]; by: string }
  | { type: "refused"; what: string };

/** The socket closed for good: signing in again, or closing the other tab, is what helps. */
export const CLOSED = { unauthorized: 4401, elsewhere: 4409 } as const;
