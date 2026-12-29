// The page's Worker. Files are served without it: only the office's socket comes here, to one
// Durable Object that knows who's in, where they're walking, and how the office is furnished.
import { type Connection, routePartykitRequest, Server } from "partyserver";
import { CLOSED, STATUSES, type Look, type Someone, type ToPage, type ToServer } from "../office/protocol.ts";
import { DOOR, FLOOR, isOpen, PLAN, placeOf, together, type Item, type Point, type Walk } from "../office/world.ts";

type Env = { Office: DurableObjectNamespace<Office>; SUPABASE_URL: string };
/** Kept with each socket, so it outlives the object's sleep: who it is, and when the board last said so. */
type Seat = Someone & { checked: number };
/** What someone comes back to: where they were, and what they'd said about themselves. */
type Left = Pick<Someone, "status" | "note" | "walk">;
type Member = Pick<Someone, "id" | "handle" | "role">;

const MINUTE = 60_000;
/** A page says hello every 4 minutes. One that hasn't for this long may have lost its membership, and is let go. */
const TRUST = 9 * MINUTE;
const LARGEST = 96 * 1024;

const isText = (value: unknown, most: number): value is string => typeof value === "string" && value.length <= most;
const isPoint = (value: unknown): value is Point =>
  Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && value[0] >= 0 && value[0] <= FLOOR.w && value[1] >= 0 && value[1] <= FLOOR.d;
const near = (value: number) => Math.round(value * 100) / 100;

function lookOf(value: unknown): Look | null {
  const { model, colors } = (value ?? {}) as Partial<Look>;
  if (!isText(model, 24) || !/^[a-z-]+$/.test(model) || typeof colors !== "object" || colors === null) return null;
  const painted = Object.entries(colors);
  return painted.length <= 8 && painted.every(([swatch, color]) => /^\d,\d$/.test(swatch) && /^#[0-9a-f]{6}$/.test(String(color))) ? { model, colors } : null;
}

function itemsOf(value: unknown): Item[] | null {
  if (!Array.isArray(value) || value.length > 400) return null;
  const items: Item[] = [];
  for (const { id, kind, x, z, r, owner } of value as Item[]) {
    if (!isText(id, 40) || !isText(kind, 24) || !isPoint([x, z]) || ![0, 1, 2, 3].includes(r) || (owner !== undefined && !isText(owner, 40))) return null;
    items.push({ id, kind, x: near(x), z: near(z), r, ...(owner ? { owner } : {}) });
  }
  return new Set(items.map(({ id }) => id)).size === items.length ? items : null;
}

export class Office extends Server<Env> {
  static options = { hibernate: true };

  #seats(): { socket: Connection<Seat>; seat: Seat }[] {
    return [...this.getConnections<Seat>()].flatMap((socket) => (socket.state ? [{ socket, seat: socket.state as Seat }] : []));
  }

  #tell(message: ToPage, except?: string): void {
    const text = JSON.stringify(message);
    for (const { socket } of this.#seats()) if (socket.id !== except) socket.send(text);
  }

  /** Who the board says a session is, or null. */
  async #member(token: unknown): Promise<Member | null> {
    if (!isText(token, 8192) || token === "") return null;
    const response = await fetch(`${this.env.SUPABASE_URL}/functions/v1/board/-/me`, { headers: { authorization: `Bearer ${token}` } });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`the board answered ${response.status}`);
    const { member, by } = (await response.json()) as { member: { userId: string; handle: string; role: Someone["role"] }; by: string };
    // An agent's token is for the board. The office is for whoever signed in.
    return by === "session" ? { id: member.userId, handle: member.handle, role: member.role } : null;
  }

  async onConnect(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + MINUTE);
  }

  async onMessage(socket: Connection<Seat>, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string" || raw.length > LARGEST) return socket.close(1009, "too large");
    let message: ToServer;
    try {
      message = JSON.parse(raw) as ToServer;
    } catch {
      return socket.close(1007, "not JSON");
    }
    if (message.type === "hello") return this.#hello(socket, message.token);
    const seat = socket.state as Seat | null;
    if (!seat) return;
    const change = (next: Partial<Seat>) => {
      const now = { ...(socket.state as Seat), ...next };
      socket.setState(now);
      return now;
    };

    switch (message.type) {
      case "walk": {
        const { path, sit } = message;
        if (!Array.isArray(path) || path.length < 1 || path.length > 40 || !path.every(isPoint) || (sit !== undefined && !Number.isFinite(sit))) return;
        const walk: Walk = { path: path.map(([x, z]) => [near(x), near(z)]), at: Date.now(), ...(sit === undefined ? {} : { sit: near(sit) }) };
        change({ walk });
        return this.#tell({ type: "walk", id: seat.id, walk });
      }
      case "status": {
        if (!STATUSES.includes(message.status) || !isText(message.note, 60)) return;
        return this.#tell({ type: "person", person: shown(change({ status: message.status, note: message.note.trim() })) });
      }
      case "look": {
        const look = lookOf(message.look);
        if (!look) return;
        await this.ctx.storage.put(`look:${seat.id}`, look);
        return this.#tell({ type: "person", person: shown(change({ look })) });
      }
      case "emote":
        if (isText(message.emoji, 16)) this.#tell({ type: "emote", id: seat.id, emoji: message.emoji });
        return;
      case "say": {
        if (!isText(message.text, 280) || message.text.trim() === "") return;
        const said = JSON.stringify({ type: "say", id: seat.id, text: message.text.trim() } satisfies ToPage);
        for (const other of this.#seats()) if (other.seat.id === seat.id || this.#hears(seat, other.seat)) other.socket.send(said);
        return;
      }
      case "wave":
        for (const other of this.#seats()) if (other.seat.id === message.to && other.seat.status !== "focus") other.socket.send(JSON.stringify({ type: "wave", id: seat.id } satisfies ToPage));
        return;
      case "signal":
        // Only between people in one conversation, by where the server has them: a call can't be set up through a wall.
        for (const other of this.#seats()) if (other.seat.id === message.to && this.#hears(seat, other.seat)) other.socket.send(JSON.stringify({ type: "signal", from: seat.id, data: message.data } satisfies ToPage));
        return;
      case "layout": {
        const items = itemsOf(message.items);
        const member = await this.#member(message.token).catch(() => null);
        if (!items || member?.id !== seat.id || member.role !== "admin") return socket.send(JSON.stringify({ type: "refused", what: items ? "Only an admin can change the office." : "That layout can't be saved." } satisfies ToPage));
        await this.ctx.storage.put(`items:${PLAN}`, items);
        return this.#tell({ type: "items", items, by: seat.handle });
      }
    }
  }

  #hears(a: Someone, b: Someone): boolean {
    const now = Date.now();
    return together(placeOf(a.walk, now).at, placeOf(b.walk, now).at, true);
  }

  async #hello(socket: Connection<Seat>, token: unknown): Promise<void> {
    let member: Member | null;
    try {
      member = await this.#member(token);
    } catch {
      // The board didn't answer. Someone who's in stays in for now, and someone new tries again.
      return socket.state ? undefined : socket.close(1013, "the board isn't answering");
    }
    const before = socket.state as Seat | null;
    if (!member || (before && before.id !== member.id)) return socket.close(CLOSED.unauthorized, "not a member of this board");
    if (before) return void socket.setState({ ...before, ...member, checked: Date.now() });

    // One office, one of you: a new tab takes over from the last.
    let left: Left | undefined;
    for (const other of this.#seats())
      if (other.seat.id === member.id) {
        left = other.seat;
        other.socket.setState(null);
        other.socket.close(CLOSED.elsewhere, "opened somewhere else");
      }
    const [look, items, kept] = await Promise.all([this.ctx.storage.get<Look>(`look:${member.id}`), this.ctx.storage.get<Item[]>(`items:${PLAN}`), this.ctx.storage.get<Left>(`left:${PLAN}:${member.id}`)]);
    left ??= kept;
    const seat: Seat = {
      ...member,
      look: look ?? { model: "", colors: {} },
      status: left?.status ?? "available",
      note: left?.note ?? "",
      // Where they left from may be from an older plan, with nothing under it now.
      walk: left && isOpen(left.walk.path.at(-1)!) ? left.walk : { path: [[near(DOOR[0] + Math.random() * DOOR[2]), near(DOOR[1] + Math.random() * DOOR[3])]], at: Date.now() },
      checked: Date.now(),
    };
    socket.setState(seat);
    socket.send(JSON.stringify({ type: "welcome", you: seat.id, now: Date.now(), people: this.#seats().map((other) => shown(other.seat)), items: items ?? null } satisfies ToPage));
    this.#tell({ type: "person", person: shown(seat) }, socket.id);
  }

  async onClose(socket: Connection<Seat>): Promise<void> {
    const seat = socket.state as Seat | null;
    if (!seat || this.#seats().some((other) => other.seat.id === seat.id && other.socket.id !== socket.id)) return;
    socket.setState(null);
    this.#tell({ type: "gone", id: seat.id }, socket.id);
    const { status, note, walk } = seat;
    const at = placeOf(walk, Date.now());
    const sat = !at.moving && walk.sit !== undefined;
    await this.ctx.storage.put(`left:${PLAN}:${seat.id}`, { status, note, walk: { path: [at.at], at: Date.now(), ...(sat ? { sit: walk.sit! } : {}) } } satisfies Left);
  }

  onError(socket: Connection<Seat>): Promise<void> {
    return this.onClose(socket);
  }

  /** Now and then: lets go of whoever never said who they are, or hasn't lately. */
  async onAlarm(): Promise<void> {
    let anyone = false;
    for (const socket of this.getConnections<Seat>()) {
      anyone = true;
      const seat = socket.state as Seat | null;
      if (!seat) socket.close(1013, "say hello first");
      else if (Date.now() - seat.checked > TRUST) socket.close(CLOSED.unauthorized, "say hello again");
    }
    if (anyone) await this.ctx.storage.setAlarm(Date.now() + 2 * MINUTE);
  }
}

/** What others may know of someone. */
const shown = ({ checked: _, ...someone }: Seat): Someone => someone;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // One office: another name would be another room for whoever thought of it.
    if (new URL(request.url).pathname !== "/parties/office/main") return new Response("not found", { status: 404 });
    return (await routePartykitRequest(request, env)) ?? new Response("not found", { status: 404 });
  },
};
