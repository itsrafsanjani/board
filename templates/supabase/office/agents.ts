import type { BoardEventView, MessageView } from "@vercel/board";
import { create } from "zustand";
import { now } from "./clock.ts";
import { notice, office, say, useOffice, whereIs, type Given } from "./office.ts";
import { standBy, standNear, wayTo } from "./routes.ts";
import { SPOTS, type Point, type Walk } from "./world.ts";

// The agents in the office. Nothing tells the office about them but the board: each one is a profile
// that did something there, and where its character goes follows from what it did last. Every page
// works it out from what its own person may read, so nobody sees an agent's work in a closed channel.

export type Doing = "idle" | "working" | "knocking" | "asking" | "asleep";
export type Agent = {
  id: string;
  /** Who runs it: `principal` on the board. */
  owner: string;
  name: string;
  doing: Doing;
  /** The task it's on, or the one it's knocking about. */
  task: { id: string; text: string } | null;
  /** Whom it walked over to ask. */
  asking: string | null;
  seen: number;
  cheer: number;
  walk: Walk;
};
type TaskRoot = MessageView & { task: NonNullable<MessageView["task"]> };
type Agents = { agents: Record<string, Agent>; tasks: Record<string, TaskRoot>; blockers: Record<string, string>; names: Record<string, string>; unread: number };

export const useAgents = create<Agents>(() => ({ agents: {}, tasks: {}, blockers: {}, names: {}, unread: 0 }));
const { getState: known, setState: set } = useAgents;

const HOUR = 3_600_000;
/** An agent that did nothing for this long isn't running, as far as anyone can tell. */
const NAP = HOUR / 2;
const GONE = 12 * HOUR;

export const personOf = (principal: string) => principal.replace(/^supabase:user:/, "");
const order = (id: string) => Object.keys(known().agents).sort().indexOf(id);
/** A board text as people read it: a mention by name, on one line. */
export const plain = (text: string) => text.replace(/@\[([^\]]+)\]/g, (_, id: string) => `@${known().names[id] ?? id.split("+").at(-1) ?? "someone"}`).replace(/\s+/g, " ").trim();
const short = (text: string, most = 90) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** Where everybody else is, or is on the way to. */
export const crowd = (but: string): Point[] => [...Object.values(office().people), ...Object.values(known().agents)].filter(({ id }) => id !== but).map(({ walk }) => walk.path.at(-1)!);

function goalOf(agent: Agent): { at: Point; sit?: number } {
  const { seats, items, people } = office();
  const benches = seats.filter(({ item }) => item.kind === "bench");
  const place = order(agent.id);
  if (agent.doing === "working" || agent.doing === "asleep") {
    const bench = benches[place % Math.max(1, benches.length)];
    if (bench && place < benches.length) return { at: bench.at, sit: bench.facing };
  }
  const here = agent.walk.path.at(-1)!;
  // Already by them is near enough: it doesn't shuffle round each time somebody passes.
  const beside = (at: Point): Point => (Math.hypot(here[0] - at[0], here[1] - at[1]) < 1.6 ? here : (standBy(office().ground, at, crowd(agent.id)) ?? at));
  if (agent.doing === "knocking") {
    const owner = people[personOf(agent.owner)];
    const desk = items.find((item) => item.owner === personOf(agent.owner));
    if (owner) return { at: beside(owner.walk.path.at(-1)!) };
    if (desk) return { at: beside([desk.x, desk.z]) };
  }
  if (agent.doing === "asking" && agent.asking) {
    const other = known().agents[agent.asking] ?? people[personOf(agent.asking)];
    if (other) return { at: beside(other.walk.path.at(-1)!) };
  }
  return { at: SPOTS[place % SPOTS.length]! };
}

/** Sends each agent where it should be, from wherever it's got to. */
function settle(jump = false): void {
  const { ground, seats } = office();
  const agents = { ...known().agents };
  let moved = false;
  for (const agent of Object.values(agents)) {
    const { at, sit } = goalOf(agent);
    const end = agent.walk.path.at(-1)!;
    const target = sit === undefined ? standNear(ground, at) : at;
    if (!target || (Math.hypot(end[0] - target[0], end[1] - target[1]) < 0.6 && agent.walk.sit === sit)) continue;
    const seat = sit === undefined ? undefined : seats.find((one) => one.at[0] === at[0] && one.at[1] === at[1]);
    const way = jump ? null : wayTo(ground, whereIs(agent.walk), target, seat);
    agents[agent.id] = { ...agent, walk: { at: now(), ...(way ?? { path: [target], ...(sit === undefined ? {} : { sit }) }) } };
    moved = true;
  }
  if (moved) set({ agents });
}

/** Folds what happened on the board into who's doing what. `live` is as it happens, and not from before. */
function apply(events: BoardEventView[], live: boolean): void {
  const { agents: before, ...rest } = known();
  const [agents, tasks, blockers, names] = [{ ...before }, { ...rest.tasks }, { ...rest.blockers }, { ...rest.names }];
  const speak: (() => void)[] = [];
  let unread = rest.unread;
  for (const event of events) {
    const { message, actor } = event;
    if (actor) names[actor.id] = actor.handle ?? actor.name ?? actor.id;
    if (message?.task && !(message.version < (tasks[message.id]?.version ?? 0))) tasks[message.id] = message as TaskRoot;
    const by = (event.payload as { by?: { actor: string; principal: string; profile: string | null } } | null)?.by;
    if (!by) continue;
    const at = Date.parse(event.createdAt);
    if (event.type === "message.posted" && live && personOf(by.actor) !== office().you) unread++;
    if (by.profile === null) continue;
    const agent: Agent = { ...(agents[by.actor] ?? { id: by.actor, owner: by.principal, name: by.profile, doing: "idle", task: null, asking: null, seen: 0, cheer: 0, walk: { path: [SPOTS[0]!], at: 0 } }), seen: at };
    agents[by.actor] = agent;
    const task = message?.task ? { id: message.id, text: plain(message.text) } : null;
    switch (event.type) {
      case "task.claimed":
        Object.assign(agent, { doing: "working", task, asking: null });
        break;
      case "task.blocked":
        Object.assign(agent, { doing: "knocking", task, asking: null });
        if (task) blockers[task.id] = by.actor;
        speak.push(() => say(by.actor, short(message?.task?.blocked?.reason ?? "I need an answer"), 9000));
        break;
      case "task.completed":
        Object.assign(agent, { doing: "idle", task: null, asking: null, cheer: at });
        speak.push(() => say(by.actor, short(`Done: ${task?.text ?? "that's finished"}`)));
        break;
      case "task.released":
      case "task.failed":
        Object.assign(agent, { doing: "idle", task: null, asking: null });
        break;
      case "message.posted": {
        if (!message || message.task) break;
        const asked = [...message.text.matchAll(/@\[([^\]]+)\]/g)].map(([, id]) => id!).find((id) => id !== by.actor);
        if (asked && live) {
          agent.asking = asked;
          // It goes back to what it was doing once it's asked.
          const back = agent.doing === "asking" ? "idle" : agent.doing;
          agent.doing = "asking";
          setTimeout(() => {
            const same = known().agents[by.actor];
            if (same?.doing === "asking" && same.asking === asked) set((s) => ({ agents: { ...s.agents, [by.actor]: { ...same, doing: back, asking: null } } })), settle();
          }, 14_000);
        }
        speak.push(() => say(by.actor, short(plain(message.text)), 9000));
        break;
      }
    }
  }
  set({ agents, tasks, blockers, names, unread });
  tidy();
  settle(!live);
  if (live) for (const one of speak) one();
}

/** Lets go of leases that ran out and agents that left. */
function tidy(): void {
  const agents: Record<string, Agent> = {};
  for (const agent of Object.values(known().agents)) {
    if (now() - agent.seen > GONE) continue;
    const task = agent.task && known().tasks[agent.task.id]?.task;
    let { doing } = agent;
    if (doing === "working" && !(task?.claim?.actor === agent.id && Date.parse(task.claim.until) > now())) doing = "idle";
    if (doing === "knocking" && task?.state !== "blocked") doing = "idle";
    if (doing === "idle" && now() - agent.seen > NAP) doing = "asleep";
    agents[agent.id] = doing === agent.doing ? agent : { ...agent, doing, task: doing === "idle" || doing === "asleep" ? null : agent.task };
  }
  set({ agents });
}

/** Questions waiting for you: tasks of yours that something is holding. */
export const knocksFor = (state: Agents, you: string): TaskRoot[] =>
  Object.values(state.tasks).filter(({ task }) => task.state === "blocked" && personOf(task.owner) === you && task.blocked?.kind !== "edited").sort((a, b) => a.version - b.version);

let given: Given;
/** Who's waiting for an answer: heard as it asked, or from before that, by the thread's own story. */
async function askerOf(id: string): Promise<string | null> {
  const heard = known().blockers[id];
  if (heard) return heard;
  const story = await given.call(`/events?re=${id}&last=100`).catch(() => null);
  if (!story?.ok) return known().tasks[id]?.task.for ?? null;
  const { events } = (await story.json()) as { events: BoardEventView[] };
  return events.findLast(({ type }) => type === "task.blocked")?.actor?.id ?? null;
}
/** Answers a knock: the words go in the task's thread, and then the task is ready again. */
export async function answer(id: string, text: string): Promise<boolean> {
  const send = (path: string, body: object) => given.call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (text && !answered.has(id)) {
    // By name: a reply alone reaches only who wrote in the thread, and an agent that only took the task never did.
    const asker = await askerOf(id);
    const said = await send("/messages", { re: id, text: asker?.includes("+") ? `@[${asker}] ${text}` : text });
    if (!said.ok) return notice("That answer didn't go through. Try again."), false;
    answered.add(id);
  }
  const freed = await send(`/tasks/${id}/unblock`, {});
  if (!freed.ok) return notice("Your answer is in the thread, but the task is still held. Try again."), false;
  answered.delete(id);
  const { task } = (await freed.json()) as { task: TaskRoot };
  set((s) => ({ tasks: { ...s.tasks, [id]: task } }));
  tidy(), settle();
  return true;
}
/** Answered in the thread and not unblocked yet: trying again doesn't say it twice. */
const answered = new Set<string>();

export const readAll = () => set({ unread: 0 });

export async function watchAgents(from: Given): Promise<void> {
  given = from;
  // The panel's page follows the board, and passes on what it hears: one feed for the two of them.
  addEventListener("message", (event) => {
    if (event.origin !== location.origin || (event.data as { board?: unknown } | null)?.board !== "events") return;
    const { events, live } = event.data as { events: BoardEventView[]; live: boolean };
    apply(events, live);
  });
  setInterval(() => (tidy(), settle()), 5000);
  // Knocking goes where its owner goes.
  useOffice.subscribe((state, last) => void ((state.people !== last.people || state.items !== last.items) && settle()));
  const open = await given.call("/tasks?limit=100").catch(() => null);
  if (!open?.ok) return;
  const { tasks } = (await open.json()) as { tasks: { message: TaskRoot }[] };
  set((s) => ({ tasks: { ...Object.fromEntries(tasks.map(({ message }) => [message.id, message])), ...s.tasks } }));
}
