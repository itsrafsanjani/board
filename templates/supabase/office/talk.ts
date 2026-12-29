import type { ActorView, BoardEventView, MessageView } from "@vercel/board";
import { create } from "zustand";
import { personOf, useAgents } from "./agents.ts";
import { notice, office, type Given } from "./office.ts";

// What people and agents say to each other: the board's threads, by the agent they're with, and each
// one's whole story, its questions and results included.

export type Actor = ActorView & { id: string };
export type Thread = { message: MessageView; replies: number; last: MessageView | null };
type Talk = {
  /** Everyone who has written here, and whether that's been read yet. */
  actors: Record<string, Actor>;
  ready: boolean;
  threads: Record<string, Thread>;
  /** The threads the board says an agent is in. */
  about: Record<string, string[]>;
  /** What happened in a thread, oldest first, once it's been opened. */
  logs: Record<string, BoardEventView[]>;
  /** The agent that last did something about a task: done, it holds it no more. */
  workers: Record<string, string>;
  channels: string[];
  /** Your inbox: how many threads have something new, and which they are. */
  inbox: number;
  fresh: string[];
};
export const useTalk = create<Talk>(() => ({ actors: {}, ready: false, threads: {}, about: {}, logs: {}, workers: {}, channels: [], inbox: 0, fresh: [] }));
const { getState: talk, setState: set } = useTalk;

let given: Given;
/** The most of a thread's story one read has. Longer ones are whole on the board's own page. */
export const LOG = 100;
/** Where people and agents talk when nobody says otherwise. */
export const HERE = "agents";

async function read<T>(path: string): Promise<T | null> {
  const response = await given.call(path).catch(() => null);
  return response?.ok ? ((await response.json()) as T) : null;
}
async function write<T>(path: string, body: object, failed: string): Promise<T | null> {
  const response = await given.call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (response?.ok) return (await response.json()) as T;
  const why = ((await response?.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message;
  notice(why ? `${failed} ${why}` : failed);
  return null;
}

const workersIn = (events: BoardEventView[]): Record<string, string> =>
  Object.fromEntries(events.flatMap(({ type, actor, message }) => (type.startsWith("task.") && message && actor && isAgent(actor.id) ? [[message.id, actor.id]] : [])));

const newer = (a: MessageView, b: MessageView | null | undefined) => !b || a.version >= b.version;
const keep = (threads: Record<string, Thread>, found: Thread[]) => {
  const next = { ...threads };
  for (const one of found) if (newer(one.message, next[one.message.id]?.message)) next[one.message.id] = one;
  return next;
};

/** An agent is a profile somebody runs: its ID is theirs, and its name. */
export const ownerOf = (id: string) => id.split("+")[0]!;
export const isAgent = (id: string) => id.includes("+");
export const nameOf = (id: string): string => talk().actors[id]?.name ?? talk().actors[id]?.handle ?? useAgents.getState().names[id] ?? id.split("+").at(-1)!;

/** The agent a thread is with: whoever has the task or holds it up, or else who's in the talk. */
export function agentIn({ message, last }: Thread): string | null {
  const { task } = message;
  const named = [...message.text.matchAll(/@\[([^\]]+)\]/g)].map(([, id]) => id!);
  return [task?.claim?.actor, useAgents.getState().blockers[message.id], task?.for, talk().workers[message.id], message.by.actor, ...named, last?.by.actor].find((id): id is string => Boolean(id && isAgent(id))) ?? null;
}
const isWith = (agent: string, thread: Thread) =>
  thread.message.task?.for === agent || thread.message.by.actor === agent || thread.last?.by.actor === agent || thread.message.text.includes(`@[${agent}]`) || agentIn(thread) === agent;
const lately = (a: Thread, b: Thread) => Date.parse((b.last ?? b.message).createdAt) - Date.parse((a.last ?? a.message).createdAt);
export const threadsOf = ({ threads, about }: Pick<Talk, "threads" | "about">, agent: string): Thread[] =>
  Object.values(threads).filter((thread) => !thread.message.deleted && (about[agent]?.includes(thread.message.id) || isWith(agent, thread))).sort(lately);

let counting: ReturnType<typeof setTimeout> | undefined;
/** What's new in your inbox: asked for once things settle, not at each event. */
export function countInbox(): void {
  clearTimeout(counting);
  counting = setTimeout(() => void read<{ unread: number; items: { thread: string }[] }>("/me/inbox?unread=1&limit=100").then((found) => found && set({ inbox: found.unread, fresh: found.items.map(({ thread }) => thread) })), 1200);
}
/** You've read a thread to its end. */
export async function markRead(id: string): Promise<void> {
  if (!talk().fresh.includes(id)) return;
  set((s) => ({ fresh: s.fresh.filter((one) => one !== id), inbox: Math.max(0, s.inbox - 1) }));
  await given.call("/me/inbox/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
  countInbox();
}
/** The threads with an agent in them that have something new for you. */
export const freshWith = ({ fresh, threads }: Pick<Talk, "fresh" | "threads">, agent?: string): string[] =>
  fresh.filter((id) => threads[id] && (agent ? isWith(agent, threads[id]) : agentIn(threads[id]) !== null));

export async function readActors(): Promise<void> {
  const found = await read<{ actors: Actor[] }>("/actors?limit=500");
  if (found) set({ actors: Object.fromEntries(found.actors.map((one) => [one.id, one])), ready: true });
}

/** What's with one agent, from before this page opened. */
export async function readAgent(agent: string): Promise<void> {
  const id = encodeURIComponent(agent);
  const [by, to, tasks] = await Promise.all([
    read<{ threads: Thread[] }>(`/threads?by=${id}&limit=50`),
    read<{ threads: Thread[] }>(`/threads?mentions=${id}&limit=50`),
    read<{ tasks: Thread[] }>(`/tasks?for=${id}&state=all&latest=1&limit=50`),
  ]);
  const found = [...(by?.threads ?? []), ...(to?.threads ?? []), ...(tasks?.tasks ?? [])];
  set((s) => ({ threads: keep(s.threads, found), about: { ...s.about, [agent]: [...new Set([...(s.about[agent] ?? []), ...found.map(({ message }) => message.id)])] } }));
}

const tell = (log: BoardEventView[], events: BoardEventView[]) => {
  const had = new Set(log.map(({ cursor }) => cursor));
  return [...log, ...events.filter(({ cursor }) => !had.has(cursor))];
};
/** A thread, and all that happened in it. */
export async function readThread(id: string): Promise<boolean> {
  const [found, story] = await Promise.all([talk().threads[id] ?? read<{ message: MessageView; replies: MessageView[] }>(`/messages/${id}`), read<{ events: BoardEventView[] }>(`/events?re=${id}&last=${LOG}`)]);
  if (!found || !story) return false;
  const replies = Array.isArray(found.replies) ? { replies: found.replies.length, last: found.replies.at(-1) ?? null } : {};
  set((s) => ({ threads: keep(s.threads, [{ ...(found as Thread), ...replies }]), logs: { ...s.logs, [id]: tell(story.events, s.logs[id] ?? []) }, workers: { ...s.workers, ...workersIn(story.events) } }));
  return true;
}

function hear(events: BoardEventView[], live: boolean): void {
  set((s) => {
    const [threads, logs, actors] = [{ ...s.threads }, { ...s.logs }, { ...s.actors }];
    for (const event of events) {
      const { message, actor } = event;
      if (actor) actors[actor.id] ??= actor as Actor;
      if (!message) continue;
      const root = message.re ?? message.id;
      const known = threads[root];
      if (message.re === null) threads[root] = newer(message, known?.message) ? { replies: known?.replies ?? 0, last: known?.last ?? null, message } : known!;
      else if (known && newer(message, known.last)) threads[root] = { ...known, replies: known.replies + (event.type === "message.posted" && known.last?.id !== message.id ? 1 : 0), last: message };
      if (logs[root]) {
        // Everything about one message says how it is now: an edit or a reaction shows where it was written.
        const said = logs[root].map((one) => (one.message?.id === message.id && newer(message, one.message) ? { ...one, message } : one));
        logs[root] = tell(said, [event]);
      }
    }
    return { threads, logs, actors, workers: { ...s.workers, ...workersIn(events) } };
  });
  // A reply to a thread this page hasn't seen: which it is, and who's in it, is worth a read.
  if (live) for (const id of new Set(events.flatMap(({ message }) => (message?.re && !talk().threads[message.re] ? [message.re] : [])))) void read<{ message: MessageView; replies: MessageView[] }>(`/messages/${id}`).then((found) => found && set((s) => ({ threads: keep(s.threads, [{ message: found.message, replies: found.replies.length, last: found.replies.at(-1) ?? null }]) })));
  if (live) countInbox();
}

export async function startTalk(from: Given): Promise<void> {
  given = from;
  // From the panel's page, as the agents hear it.
  addEventListener("message", (event) => {
    if (event.origin !== location.origin || (event.data as { board?: unknown } | null)?.board !== "events") return;
    const { events, live } = event.data as { events: BoardEventView[]; live: boolean };
    hear(events, live);
  });
  countInbox();
  const [, threads, channels] = await Promise.all([readActors(), read<{ threads: Thread[] }>("/threads?limit=100"), read<{ channels: { path: string }[] }>("/channels?limit=200")]);
  set((s) => ({ threads: keep(s.threads, threads?.threads ?? []), channels: channels?.channels.map(({ path }) => path) ?? [] }));
}

export const isMine = (agent: string) => personOf(ownerOf(agent)) === office().you;
/** Writes to an agent, in a thread of its own. Naming it is what puts it in the agent's inbox. Answers the thread's ID. */
export async function message(agent: string, text: string, channel: string): Promise<string | null> {
  const sent = await write<{ message: MessageView }>("/messages", { channel, text: `@[${agent}] ${text}` }, "That didn't go through.");
  return sent && opened(sent.message);
}
/** Gives an agent of yours something to do. It's theirs by name: a task for nobody is one nobody hears of. */
export async function giveTask(agent: string, text: string, channel: string): Promise<string | null> {
  const sent = await write<{ task: MessageView }>("/tasks", { channel, text, for: agent }, "That task didn't go through.");
  return sent && opened(sent.task);
}
function opened(root: MessageView): string {
  set((s) => ({ threads: keep(s.threads, [{ message: root, replies: 0, last: null }]), channels: s.channels.includes(root.channel) ? s.channels : [...s.channels, root.channel] }));
  return root.id;
}
/** Replies in a thread. The agent it's with is named, so it hears even when it only ever took the task. */
export async function reply(id: string, text: string, agent: string | null): Promise<boolean> {
  return (await write("/messages", { re: id, text: agent ? `@[${agent}] ${text}` : text }, "That reply didn't go through.")) !== null;
}
export const cancelTask = (id: string) => write(`/tasks/${id}/cancel`, { reason: "Called off in the office" }, "That task can't be called off now.");
/** Has a failed task tried again. An agent hears of a message and not of that, so it's told. */
export async function retryTask(id: string, agent: string | null): Promise<void> {
  if ((await write(`/tasks/${id}/reopen`, {}, "That task can't be tried again now.")) !== null) await reply(id, "Please try this again.", agent);
}
/** A new key of yours, for an agent. */
export const newKey = (name: string) => write<{ token: string }>("/-/tokens", { name }, "Couldn't make a key.");
