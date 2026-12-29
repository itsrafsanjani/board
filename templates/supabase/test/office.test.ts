// The office's server as it runs, in `wrangler dev`, against a stand-in for the board that knows four sessions.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { CLOSED, type ToPage, type ToServer } from "../office/protocol.ts";
import { CATALOG } from "../office/catalog.ts";
import { groundOf, seatsOf, wayTo } from "../office/routes.ts";
import { firstLayout, isTaken, placeOf, roomAt, together } from "../office/world.ts";

const PORT = 8791;
const members: Record<string, { member: { userId: string; email: string; handle: string; role: string }; by: string }> = {
  ada: { member: { userId: "id-ada", email: "ada@example.com", handle: "ada", role: "admin" }, by: "session" },
  grace: { member: { userId: "id-grace", email: "grace@example.com", handle: "grace", role: "member" }, by: "session" },
  linus: { member: { userId: "id-linus", email: "linus@example.com", handle: "linus", role: "member" }, by: "session" },
  agent: { member: { userId: "id-ada", email: "ada@example.com", handle: "ada", role: "admin" }, by: "token" },
};
let board: Server;
let worker: ChildProcess;
const state = mkdtempSync(join(tmpdir(), "office-"));

before(async () => {
  board = createServer((request, response) => {
    const who = members[(request.headers.authorization ?? "").replace("Bearer ", "")];
    response.writeHead(who && request.url === "/functions/v1/board/-/me" ? 200 : 401, { "content-type": "application/json" }).end(JSON.stringify(who ?? {}));
  });
  await new Promise<void>((resolve) => board.listen(0, "127.0.0.1", resolve));
  const { port } = board.address() as { port: number };
  worker = spawn("npx", ["-y", "wrangler@4", "dev", "--port", String(PORT), "--persist-to", state, "--var", `SUPABASE_URL:http://127.0.0.1:${port}`], { stdio: "ignore", detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  for (let i = 0; i < 120; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/parties/office/main`).then(() => true, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("wrangler dev didn't start");
});
after(() => {
  if (worker.pid) process.kill(-worker.pid);
  board.close();
  rmSync(state, { recursive: true, force: true });
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A socket that keeps what it hears. */
async function enter(token: string | null) {
  const socket = new WebSocket(`ws://127.0.0.1:${PORT}/parties/office/main`);
  const heard: ToPage[] = [];
  let closed: number | null = null;
  socket.addEventListener("message", (event) => heard.push(JSON.parse(String(event.data))));
  socket.addEventListener("close", (event) => (closed = event.code));
  await new Promise((resolve, reject) => (socket.addEventListener("open", resolve), socket.addEventListener("error", reject)));
  const send = (message: ToServer) => socket.send(JSON.stringify(message));
  if (token !== null) send({ type: "hello", token });
  const until = async <Type extends ToPage["type"]>(type: Type, which: (message: Extract<ToPage, { type: Type }>) => boolean = () => true) => {
    for (let i = 0; i < 100; i++) {
      const found = heard.find((message) => message.type === type && which(message as never));
      if (found) return found as Extract<ToPage, { type: Type }>;
      await pause(50);
    }
    throw new Error(`never heard ${type}: ${JSON.stringify(heard)}`);
  };
  return { heard, send, until, closed: () => closed, leave: () => socket.close() };
}
const inMaple = { type: "walk", path: [[1, 4]] } as const satisfies ToServer;
const inCedar = { type: "walk", path: [[7, 4]] } as const satisfies ToServer;

test("nobody hears anything before the board says they're a member", async () => {
  const [stranger, silent, agent] = [await enter("made-up"), await enter(null), await enter("agent")];
  const ada = await enter("ada");
  await ada.until("welcome");
  silent.send({ type: "say", text: "let me in" });
  silent.send({ type: "layout", items: [], token: "made-up" });
  ada.send(inMaple);
  await pause(600);
  assert.equal(stranger.closed(), CLOSED.unauthorized);
  assert.equal(agent.closed(), CLOSED.unauthorized);
  assert.deepEqual([stranger.heard, silent.heard, agent.heard], [[], [], []]);
  assert.ok(!ada.heard.some(({ type }) => type === "say" || type === "items"));
  silent.leave(), ada.leave();
});

test("people see each other come, walk, and go, and never an email", async () => {
  const ada = await enter("ada");
  const { people } = await ada.until("welcome");
  assert.deepEqual(people.map(({ handle }) => handle), ["ada"]);
  const grace = await enter("grace");
  assert.equal((await grace.until("welcome")).people.length, 2);
  await ada.until("person", ({ person }) => person.handle === "grace");
  grace.send({ type: "walk", path: [[2, 8], [5, 8]] });
  const { walk } = await ada.until("walk", ({ id }) => id === "id-grace");
  assert.deepEqual(walk.path, [[2, 8], [5, 8]]);
  // Outside the office, or not a path at all: nobody hears of it.
  const before = ada.heard.length;
  for (const path of [[[-1, 8]], [[2, 800]], [], [[1, NaN]], "home"]) grace.send({ type: "walk", path } as never);
  await pause(400);
  assert.equal(ada.heard.length, before);
  grace.leave();
  await ada.until("gone", ({ id }) => id === "id-grace");
  assert.ok(!JSON.stringify(ada.heard).includes("@example.com"));
  ada.leave();
});

test("a room keeps its talk and its calls in", async () => {
  const [ada, grace, linus] = [await enter("ada"), await enter("grace"), await enter("linus")];
  for (const one of [ada, grace, linus]) await one.until("welcome");
  ada.send(inMaple), grace.send(inMaple), linus.send(inCedar);
  await linus.until("walk", ({ id }) => id === "id-linus");
  await pause(200);
  ada.send({ type: "say", text: "between us" });
  ada.send({ type: "signal", to: "id-grace", data: { offer: 1 } });
  ada.send({ type: "signal", to: "id-linus", data: { offer: 2 } });
  linus.send({ type: "signal", to: "id-ada", data: { offer: 3 } });
  await grace.until("say");
  await grace.until("signal", ({ from }) => from === "id-ada");
  await pause(400);
  assert.ok(!linus.heard.some(({ type }) => type === "say" || type === "signal"));
  assert.ok(!ada.heard.some(({ type }) => type === "signal"));
  for (const one of [ada, grace, linus]) one.leave();
});

test("only an admin changes the office, and it's kept", async () => {
  const [ada, grace] = [await enter("ada"), await enter("grace")];
  await ada.until("welcome"), await grace.until("welcome");
  const items = firstLayout().slice(0, 3);
  grace.send({ type: "layout", items, token: "grace" });
  await grace.until("refused");
  // Somebody else's session doesn't make them one.
  grace.send({ type: "layout", items, token: "ada" });
  await pause(500);
  assert.ok(!ada.heard.some(({ type }) => type === "items"));
  ada.send({ type: "layout", items, token: "ada" });
  assert.deepEqual((await grace.until("items")).items.map(({ id }) => id), items.map(({ id }) => id));
  ada.send({ type: "status", status: "focus", note: "writing" });
  ada.send(inCedar);
  ada.send({ type: "look", look: { model: "male-e", colors: { "4,2": "#aa3355" } } });
  await grace.until("person", ({ person }) => person.look.model === "male-e");
  ada.leave(), grace.leave();
  await pause(300);
  const again = await enter("ada");
  const welcome = await again.until("welcome");
  assert.equal(welcome.items?.length, 3);
  const [back] = welcome.people;
  assert.equal(back!.look.colors["4,2"], "#aa3355");
  assert.deepEqual([back!.status, back!.note, back!.walk.path], ["focus", "writing", [[7, 4]]]);
  again.leave();
});

test("a second tab takes over from the first, where it was", async () => {
  const [ada, first] = [await enter("ada"), await enter("grace")];
  await ada.until("welcome"), await first.until("welcome");
  first.send(inCedar);
  await ada.until("walk", ({ id }) => id === "id-grace");
  const second = await enter("grace");
  const { people } = await second.until("welcome");
  assert.equal(people.filter(({ id }) => id === "id-grace").length, 1);
  assert.deepEqual(people.find(({ id }) => id === "id-grace")!.walk.path, [[7, 4]]);
  await pause(300);
  assert.equal(first.closed(), CLOSED.elsewhere);
  assert.ok(!ada.heard.some(({ type }) => type === "gone"));
  ada.leave(), second.leave();
});

test("a walk is where the clock says, and earshot ends a step further than it starts", () => {
  const walk = { path: [[0, 0], [3.2, 0], [3.2, 3.2]] as [number, number][], at: 1000 };
  assert.deepEqual(placeOf(walk, 1500).at.map((n) => Math.round(n * 10) / 10), [1.6, 0]);
  assert.deepEqual(placeOf(walk, 2500).at.map((n) => Math.round(n * 10) / 10), [3.2, 1.6]);
  assert.equal(placeOf(walk, 9000).moving, false);
  assert.equal(roomAt([3, 2]), "maple");
  assert.ok(together([15, 10], [17, 10]) && !together([15, 10], [18, 10]) && together([15, 10], [18, 10], true));
  // Either side of the glass is close, and not together.
  assert.ok(!together([3, 4.8], [3, 5.3], true));
});

test("a way through the office goes round what's in it, by the door, and into a seat", () => {
  const items = firstLayout();
  const [ground, seats] = [groundOf(items), seatsOf(items)];
  const seat = seats.find(({ item }) => item.kind === "meeting" && item.x < 6)!;
  const way = wayTo(ground, [18, 11.8], seat.at, seat)!;
  assert.equal(way.sit, seat.facing);
  assert.deepEqual(way.path.at(-1), seat.at);
  // Every step but the last, into the chair, clears the furniture itself, and it comes in by Maple's one door.
  const inside = (x: number, z: number) => items.find(({ kind, r, ...item }) => {
    const { size, flat } = CATALOG[kind]!;
    const [w, d] = r % 2 ? [size[1], size[0]] : size;
    return !flat && Math.abs(x - item.x) < w / 2 && Math.abs(z - item.z) < d / 2;
  });
  let door = false;
  for (let i = 1; i < way.path.length - 1; i++)
    for (let part = 0; part <= 1; part += 0.02) {
      const [x, z] = [0, 1].map((axis) => way.path[i - 1]![axis]! + (way.path[i]![axis]! - way.path[i - 1]![axis]!) * part) as [number, number];
      assert.equal(inside(x, z)?.id, undefined, `through it at ${x.toFixed(2)}, ${z.toFixed(2)}`);
      if (Math.abs(z - 5) < 0.1 && x < 6) door ||= x > 2.2 && x < 3.8;
    }
  assert.ok(door);
  // And everyone's own desk can be got to.
  for (const one of seats) assert.ok(wayTo(ground, [18, 11.8], one.at, one), `no way to ${one.item.id}`);
});

test("a seat somebody's in is taken, as the server rounds where they are", () => {
  for (const { at, facing } of seatsOf(firstLayout())) {
    const rounded = at.map((n) => Math.round(n * 100) / 100) as [number, number];
    assert.ok(isTaken(at, [{ path: [[18, 12], rounded], at: 0, sit: facing }]));
    assert.ok(!isTaken(at, [{ path: [rounded], at: 0 }]));
  }
});
