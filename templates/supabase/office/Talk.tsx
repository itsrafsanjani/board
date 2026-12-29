import type { BoardEventView, MessageView } from "@vercel/board";
import { ArrowLeft, ArrowUp, Check, Copy, Plus, SquareArrowOutUpRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { answer, personOf, plain, useAgents, type Agent } from "./agents.ts";
import { now } from "./clock.ts";
import { modelOf, office, useOffice } from "./office.ts";
import { usePortrait } from "./portraits.ts";
import type { Someone } from "./protocol.ts";
import { NAME, PROGRAMS, setup, type Program } from "./setup.ts";
import { agentIn, cancelTask, freshWith, giveTask, HERE, isAgent, isMine, LOG, markRead, message, nameOf, newKey, ownerOf, readActors, readAgent, readThread, reply, retryTask, threadsOf, useTalk, type Thread } from "./talk.ts";

// The office's own side of the board: your agents, what you say to each other, and everyone's tasks.
// Where it is, is a path of its own: #agents, #agents/<id>, #thread/<id>, #tasks, #connect.

const base = document.querySelector<HTMLMetaElement>('meta[name="inspect-base"]')?.content ?? "";

/** Somebody's portrait, from their own character. */
export function Face({ of, size = 36 }: { of: Pick<Someone, "id" | "look"> | "robot"; size?: number }) {
  const picture = usePortrait(`${base}/models/people/${of === "robot" ? of : modelOf(of)}.glb`, of === "robot" ? {} : of.look.colors);
  return <span className="face" style={{ width: size, height: size }}>{picture && <img alt="" src={picture} />}</span>;
}
/** Behind each agent's face, a color of its own: they're all robots. */
const BEHIND = ["#dfe5ff", "#ffe3cc", "#cdf2e2", "#ffd9e6", "#fff0b8", "#d3eefb"];
function AgentFace({ id, size = 36 }: { id: string; size?: number }) {
  const which = [...nameOf(id)].reduce((sum, letter) => (sum * 41 + letter.charCodeAt(0)) % 997, 9) % BEHIND.length;
  return <span className="behind" style={{ "--behind": BEHIND[which] } as React.CSSProperties}><Face of="robot" size={size} /></span>;
}
/** Whoever wrote something: an agent, someone who's in, or the first letter of someone who isn't. */
function Portrait({ id, size = 32 }: { id: string; size?: number }) {
  const person = useOffice((s) => s.people[personOf(id)]);
  if (isAgent(id)) return <AgentFace id={id} size={size} />;
  return person ? <Face of={person} size={size} /> : <span className="face letter" style={{ width: size, height: size }}>{nameOf(id).slice(0, 1)}</span>;
}

/** How long ago, in as few words as it takes. */
function ago(at: string | number): string {
  const minutes = Math.max(0, (now() - (typeof at === "number" ? at : Date.parse(at))) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${Math.floor(minutes)}m`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`;
  return minutes < 60 * 24 * 7 ? `${Math.floor(minutes / 60 / 24)}d` : new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
/** Counts on while it's looked at. */
function useTick(): void {
  const [, tick] = useState(0);
  useEffect(() => {
    const on = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(on);
  }, []);
}

/** Without the names it's written to, when that's the agent it's with, or you: who that is shows already. */
function bare(text: string, agent?: string | null): string {
  const to = [agent, `supabase:user:${office().you}`].find((id) => id && text.startsWith(`@[${id}]`));
  return to ? bare(text.slice(to.length + 3).replace(/^[\s,:]+/, ""), agent) : text;
}
/** A line of it, for a list: without the marks that make it bold or code. */
const inShort = (text: string, agent?: string | null) => plain(bare(text, agent)).replace(/\*\*|`/g, "");
function Words({ text }: { text: string }) {
  const named = text.replace(/@\[([^\]]+)\]/g, (_, id: string) => `**@${nameOf(id).replace(/[*_\\`]/g, "")}**`);
  return <div className="words"><Markdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}>{named}</Markdown></div>;
}

type State = { say: string; tone: "alert" | "sun" | "live" | "" };
/** Where a task has got to, for whoever's looking. */
function stateOf({ task }: MessageView, you: string): State | null {
  if (!task) return null;
  switch (task.state) {
    case "blocked": return personOf(task.owner) === you ? { say: task.blocked?.kind === "edited" ? "Needs your go-ahead" : "Needs your answer", tone: "alert" } : { say: `Waiting for ${nameOf(ownerOf(task.owner))}`, tone: "alert" };
    case "claimed": return { say: "Working on it", tone: "sun" };
    case "ready": return { say: "Up next", tone: "" };
    case "waiting": return { say: "Waiting for another task", tone: "" };
    case "completed": return { say: "Done", tone: "live" };
    case "failed": return { say: "Didn't work out", tone: "alert" };
    default: return { say: "Called off", tone: "" };
  }
}
const Pill = ({ state }: { state: State }) => <span className={`pill ${state.tone}`}>{state.say}</span>;

/** What an agent's up to, as far as the board can tell. One that waits for messages writes nothing, so quiet isn't gone. */
function upTo(agent: Agent | undefined, last: string | undefined): { say: string; dot: string } {
  if (agent?.doing === "working" && agent.task) return { say: `Working on: ${agent.task.text}`, dot: "working" };
  if (agent?.doing === "knocking") return { say: personOf(agent.owner) === office().you ? "Needs your answer" : `Waiting for ${nameOf(ownerOf(agent.owner))}`, dot: "knocking" };
  if (agent?.doing === "asking") return { say: "Asking somebody", dot: "asking" };
  if (agent?.doing === "idle") return { say: "Free", dot: "idle" };
  const seen = agent?.seen ?? (last ? Date.parse(last) : null);
  return { say: seen ? `Last heard from ${ago(seen) === "now" ? "just now" : /\d[mhd]$/.test(ago(seen)) ? `${ago(seen)} ago` : `on ${ago(seen)}`}` : "Hasn't said anything yet", dot: "asleep" };
}

function Head({ title, sub, back, face, children }: { title: string; sub?: ReactNode; back?: (() => void) | undefined; face?: ReactNode; children?: ReactNode }) {
  return <header className="talk-head">{back && <button type="button" className="back" aria-label="Back" onClick={back}><ArrowLeft size={18} /></button>}{face}<div><b>{title}</b>{sub && <small>{sub}</small>}</div>{children}</header>;
}

function Row({ thread, agent, go, sorted = false }: { thread: Thread; agent?: string; go: Go; sorted?: boolean }) {
  const you = useOffice((s) => s.you);
  const { message: root, last } = thread;
  const fresh = useTalk((s) => s.fresh.includes(root.id));
  // In a list by where they've got to, the plain ones needn't say it again.
  const state = sorted && ["ready", "completed"].includes(root.task?.state ?? "") ? null : stateOf(root, you);
  const who = agent ?? agentIn(thread);
  const { task } = root;
  const under = task?.state === "blocked" && task.blocked?.reason ? inShort(task.blocked.reason) : task?.state === "completed" && task.result ? inShort(task.result) : last ? `${last.by.actor === root.by.actor && !isAgent(last.by.actor) && personOf(last.by.actor) === you ? "You" : nameOf(last.by.actor)}: ${inShort(last.text, who)}` : "";
  return (
    <button type="button" className="row" onClick={() => go(`#thread/${root.id}`)}>
      {!agent && (who ? <Portrait id={who} /> : <Portrait id={root.by.actor} />)}
      <span><b>{inShort(root.text, who) || "A file"}</b>{under && <small>{under}</small>}{(state || (!agent && who)) && <span className="line">{state && <Pill state={state} />}{!agent && who && <small>{nameOf(who)}</small>}</span>}</span>
      <time>{fresh && <i className="fresh" title="New" />}{ago((last ?? root).createdAt)}</time>
    </button>
  );
}

/** Where to write. Enter sends, and what was written stays until it's gone through. */
function Writer({ placeholder, action, send, children, tall = false }: { placeholder: string; action: string; send: (text: string) => Promise<unknown>; children?: ReactNode; tall?: boolean }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const area = box.current!;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight + 2, 200)}px`;
  }, [text]);
  return (
    <form className="writer" onSubmit={async (event) => {
      event.preventDefault();
      if (sending || !text.trim()) return;
      setSending(true);
      const sent = await send(text.trim());
      setSending(false);
      if (sent) setText("");
    }}>
      <textarea ref={box} rows={tall ? 2 : 1} value={text} placeholder={placeholder} aria-label={placeholder} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && (event.preventDefault(), event.currentTarget.form!.requestSubmit())} />
      <footer>{children}<button className="send" disabled={sending || !text.trim()}>{sending ? "Sending…" : action}<ArrowUp size={15} strokeWidth={2.6} /></button></footer>
    </form>
  );
}
const mayWrite = () => office().people[office().you]?.role !== "viewer";

/** Which channel it goes in: the one you last wrote in here, until you say otherwise. */
function useChannel(): [string, ReactNode] {
  const channels = useTalk((s) => s.channels);
  const [channel, setChannel] = useState(() => localStorage.getItem("office.channel") ?? HERE);
  const all = [...new Set([HERE, channel, ...channels])];
  return [channel, <label key="channel" className="in" title="The channel it's kept in. Everyone who can read that channel can read this.">in <select value={channel} onChange={({ target }) => (setChannel(target.value), localStorage.setItem("office.channel", target.value))}>{all.map((path) => <option key={path} value={path}>#{path}</option>)}</select></label>];
}

type Go = (to: string) => void;

function Agents({ go }: { go: Go }) {
  useTick();
  const { actors, ready, threads, about, fresh } = useTalk();
  const working = useAgents((s) => s.agents);
  const ids = [...new Set([...Object.values(actors).filter(({ id }) => isAgent(id)).map(({ id }) => id), ...Object.keys(working)])];
  const one = (id: string) => {
    const latest = threadsOf({ threads, about }, id)[0];
    const last = latest && (latest.last ?? latest.message);
    const { say, dot } = upTo(working[id], undefined);
    return { id, at: last ? Date.parse(last.createdAt) : 0, last, latest, say, dot };
  };
  const sorted = ids.map(one).sort((a, b) => Number(b.dot === "knocking") - Number(a.dot === "knocking") || b.at - a.at);
  const list = (title: string, some: typeof sorted) => some.length > 0 && (
    <section><h3>{title}</h3>{some.map(({ id, last, say, dot }) => (
      <button type="button" className="row" key={id} onClick={() => go(`#agents/${id}`)}>
        <span className="who"><AgentFace id={id} size={42} /><i className={`dot ${dot}`} /></span>
        <span><b>{nameOf(id)}{!isMine(id) && <em>{nameOf(ownerOf(id))}'s</em>}</b><small className={dot === "knocking" ? "alert" : ""}>{dot === "asleep" && last ? inShort(last.text, id) : say}</small></span>
        {last && <time>{freshWith({ fresh, threads }, id).length > 0 && <i className="fresh" title="New" />}{ago(last.createdAt)}</time>}
      </button>
    ))}</section>
  );
  return (
    <>
      <Head title="Agents" sub="Message them, or give them something to do" />
      <div className="talk-body">
        {list("Yours", sorted.filter(({ id }) => isMine(id)))}
        {list("Your team's", sorted.filter(({ id }) => !isMine(id)))}
        {ready && ids.length === 0 && <div className="blank"><Face of="robot" size={84} /><b>No agents here yet</b><p>Connect the coding agent you already use. It gets a desk in the office, and you can message it, give it tasks, and answer its questions from here.</p></div>}
      </div>
      {mayWrite() && <div className="talk-foot"><button type="button" className="wide" onClick={() => go("#connect")}><Plus size={17} />Connect an agent</button></div>}
    </>
  );
}

function WithAgent({ id, go }: { id: string; go: Go }) {
  useTick();
  const { threads, about } = useTalk();
  const working = useAgents((s) => s.agents[id]);
  const mine = isMine(id);
  const [asTask, setAsTask] = useState(false);
  const [channel, picker] = useChannel();
  const [read, setRead] = useState(false);
  useEffect(() => (setRead(false), void readAgent(id).then(() => setRead(true))), [id]);
  const all = threadsOf({ threads, about }, id);
  const heard = all.flatMap(({ message: root, last }) => [root, last]).filter((one) => one?.by.actor === id).map((one) => one!.createdAt).sort().at(-1);
  const { say, dot } = upTo(working, heard);
  const name = nameOf(id);
  return (
    <>
      <Head title={mine ? name : `${nameOf(ownerOf(id))}'s ${name}`} sub={<><i className={`dot ${dot}`} />{say}</>} back={() => go("#agents")} face={<AgentFace id={id} />} />
      <div className="talk-body">
        {all.map((thread) => <Row key={thread.message.id} thread={thread} agent={id} go={go} />)}
        {read && all.length === 0 && <div className="blank"><b>Nothing between you yet</b><p>{mine ? `Ask ${name} a question, or give it a task.` : `Ask ${name} a question. Tasks are for ${nameOf(ownerOf(id))} to give.`}</p></div>}
      </div>
      {mayWrite() && (
        <div className="talk-foot">
          {mine && <div className="pick" role="group" aria-label="What to send"><button type="button" aria-pressed={!asTask} onClick={() => setAsTask(false)}>Message</button><button type="button" aria-pressed={asTask} onClick={() => setAsTask(true)}>Task</button></div>}
          <Writer tall placeholder={asTask ? `What should ${name} do?` : `Message ${name}`} action={asTask ? "Give task" : "Send"} send={async (text) => { const sent = await (asTask ? giveTask(id, text, channel) : message(id, text, channel)); if (sent) go(`#thread/${sent}`); return sent; }}>{picker}</Writer>
          {dot === "asleep" && <p className="hint">{name} is quiet. It gets this when it next looks at the board.</p>}
        </div>
      )}
    </>
  );
}

/** One thing that happened in a thread. */
function Told({ event, agent, you, before }: { event: BoardEventView; agent: string | null; you: string; before: BoardEventView | undefined }) {
  const by = event.actor?.id ?? "";
  const { message: about } = event;
  const payload = event.payload as { reason?: string; result?: string | null; kind?: string };
  const name = personOf(by) === you && !isAgent(by) ? "You" : nameOf(by);
  const told = (extra: string, children: ReactNode) => {
    const same = before && before.actor?.id === by && ["message.posted", "task.blocked"].includes(before.type) && Date.parse(event.createdAt) - Date.parse(before.createdAt) < 300_000;
    return <article className={`said ${extra}${same ? " same" : ""}`}>{same ? <span className="space" /> : <Portrait id={by} />}<div>{!same && <header><b>{name}</b><time>{ago(event.createdAt)}</time></header>}{children}</div></article>;
  };
  const noted = (text: string) => <p className="noted">{text}<time>{ago(event.createdAt)}</time></p>;
  switch (event.type) {
    case "message.posted": {
      if (!about || about.deleted) return null;
      const seen = Object.values(about.reactions).flat().filter((one) => isAgent(one) && one !== by);
      return told("", <>
        <Words text={bare(about.text, agent)} />
        {about.attachments.length > 0 && <p className="files">{about.attachments.length === 1 ? "1 file" : `${about.attachments.length} files`}, on the board's page</p>}
        {seen.length > 0 && <small className="seen"><Check size={13} />Seen by {[...new Set(seen)].map(nameOf).join(", ")}</small>}
      </>);
    }
    case "task.blocked": return payload.kind === "edited" ? noted(`${name} changed what this says, so it's on hold`) : told("asks", <Words text={payload.reason ?? "I need an answer."} />);
    case "task.claimed": return noted(`${name} started on it`);
    case "task.completed": return told("done", <><small className="seen"><Check size={13} />Done</small>{payload.result && <Words text={payload.result} />}</>);
    case "task.failed": return told("asks", <><small>Couldn't do it</small>{payload.reason && <Words text={payload.reason} />}</>);
    case "task.released": return noted(`${name} put it back`);
    case "task.canceled": return noted(`${name} called it off`);
    case "task.reopened": return noted(`${name} asked for another try`);
    default: return null;
  }
}

function Story({ id, go, back, elsewhere }: { id: string; go: Go; back: string; elsewhere: (channel: string, id: string) => void }) {
  useTick();
  const you = useOffice((s) => s.you);
  const thread = useTalk((s) => s.threads[id]);
  const log = useTalk((s) => s.logs[id]);
  const [missing, setMissing] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  // What's new keeps in view, unless you've gone up to read.
  const low = useRef(true);
  useEffect(() => (setMissing(false), (low.current = true), void readThread(id).then((found) => setMissing(!found))), [id]);
  const events = (log ?? []).filter(({ type }) => !type.startsWith("reaction") && !type.startsWith("label"));
  useEffect(() => void (low.current && body.current?.scrollTo({ top: body.current.scrollHeight })), [events.length, thread === undefined]);
  const fresh = useTalk((s) => s.fresh.includes(id));
  useEffect(() => void (fresh && log && markRead(id)), [fresh, id, log === undefined, events.length]);
  if (!thread || !log) return <><Head title={missing ? "This isn't here" : "Opening…"} back={() => go(back)} />{missing && <div className="blank"><p>It may be deleted, or in a channel you can't read.</p></div>}</>;
  const { message: root } = thread;
  const { task } = root;
  const agent = agentIn(thread);
  const state = stateOf(root, you);
  const mine = task && personOf(task.owner) === you;
  const asked = events.findLast(({ type }) => type === "task.blocked");
  const held = task?.state === "blocked" && mine;
  // Answered from somewhere that doesn't let the task go on.
  const said = held && asked && events.some(({ type, actor, createdAt }) => type === "message.posted" && actor && personOf(actor.id) === you && createdAt > asked.createdAt);
  const over = task && ["completed", "failed", "canceled"].includes(task.state);
  const who = agent ? nameOf(agent) : null;
  return (
    <>
      <Head title={who ? (task ? `Task for ${who}` : `With ${who}`) : task ? "Task" : "Thread"} sub={<>{state && <Pill state={state} />}#{root.channel}</>} back={() => go(back)}>
        <button type="button" className="back away" aria-label="Open on the board's page" title="Open on the board's page" onClick={() => elsewhere(root.channel, id)}><SquareArrowOutUpRight size={16} /></button>
      </Head>
      <div className="talk-body story" ref={body} onScroll={({ currentTarget: at }) => (low.current = at.scrollHeight - at.scrollTop - at.clientHeight < 60)}>
        {events.length >= LOG - 1 && <p className="noted">Earlier messages are on the board's page</p>}
        {events.map((event, i) => <Told key={event.cursor} event={event} agent={agent} you={you} before={events[i - 1]} />)}
        {task?.state === "ready" && <p className="noted">{task.for ? `Waiting for ${nameOf(task.for)} to pick it up` : "Nobody has taken this yet"}</p>}
      </div>
      {mayWrite() && (
        <div className="talk-foot">
          {mine && (said || (held && task.blocked?.kind === "edited") || task.state === "failed" || task.state === "ready") && (
            <div className="acts">
              {held && <button type="button" className="main" onClick={() => void answer(id, "Go ahead.")}>Let it continue</button>}
              {task.state === "failed" && <button type="button" onClick={() => void retryTask(id, agent)}>Try again</button>}
              {!over && <button type="button" onClick={() => void cancelTask(id)}>Call it off</button>}
            </div>
          )}
          <Writer key={held ? "answer" : "reply"} placeholder={held ? `Answer ${who ?? "it"}` : who ? `Reply to ${who}` : "Reply"} action={held ? "Answer" : "Reply"} send={async (text) => { low.current = true; return held ? answer(id, text) : reply(id, text, agent); }} />
        </div>
      )}
    </>
  );
}

function Tasks({ go, elsewhere }: { go: Go; elsewhere: () => void }) {
  useTick();
  const you = useOffice((s) => s.you);
  const tasks = useAgents((s) => s.tasks);
  const actors = useTalk((s) => s.actors);
  const [channel, picker] = useChannel();
  const [chosen, setTo] = useState("");
  const agents = Object.keys(actors).filter((id) => isAgent(id) && isMine(id));
  const to = chosen || agents[0];
  const all: Thread[] = Object.values(tasks).filter(({ deleted }) => !deleted).map((root) => ({ message: root, replies: 0, last: null })).sort((a, b) => b.message.version - a.message.version);
  const of = (...states: string[]) => all.filter(({ message: { task } }) => states.includes(task!.state));
  const yours = of("blocked").filter(({ message: { task } }) => personOf(task!.owner) === you);
  const list = (title: string, some: Thread[]) => some.length > 0 && <section><h3>{title}<em>{some.length}</em></h3>{some.map((thread) => <Row key={thread.message.id} thread={thread} go={go} sorted />)}</section>;
  return (
    <>
      <Head title="Tasks" sub="Everyone's, and who's on them"><button type="button" className="back away" aria-label="All tasks, with filters" title="All tasks, with filters" onClick={elsewhere}><SquareArrowOutUpRight size={16} /></button></Head>
      <div className="talk-body">
        {list("Needs you", yours)}
        {list("In progress", [...of("claimed"), ...of("blocked").filter((one) => !yours.includes(one))])}
        {list("Up next", of("ready", "waiting"))}
        {list("Done", of("completed").slice(0, 15))}
        {list("Didn't happen", of("failed", "canceled").slice(0, 5))}
        {all.length === 0 && <div className="blank"><b>Nothing to do</b><p>What you and your team give your agents to do shows here, with who is on it.</p></div>}
      </div>
      {mayWrite() && <div className="talk-foot">{to ? (
        <Writer tall placeholder="What needs doing?" action="Give task" send={(text) => giveTask(to, text, channel)}>
          <label className="in">to <select value={to} onChange={({ target }) => setTo(target.value)}>{agents.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}</select></label>{picker}
        </Writer>
      ) : <button type="button" className="wide" onClick={() => go("#connect")}><Plus size={17} />Connect an agent to give it tasks</button>}</div>}
    </>
  );
}

function Copied({ text, children }: { text: string; children: ReactNode }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="copy" onClick={() => void navigator.clipboard.writeText(text).then(() => (setDone(true), setTimeout(() => setDone(false), 2000)))}>{done ? <Check size={15} /> : <Copy size={15} />}{done ? "Copied" : children}</button>;
}

function Connect({ go, url }: { go: Go; url: string }) {
  const [program, setProgram] = useState<Program>("claude");
  const [name, setName] = useState("claude");
  const [made, setMade] = useState<{ paste: string; again: string; id: string; at: number } | null>(null);
  const [making, setMaking] = useState(false);
  const you = office().you;
  const here = useAgents((s) => (made ? (s.agents[made.id]?.seen ?? 0) > made.at : false));
  useEffect(() => void (here && readActors()), [here]);
  if (made)
    return (
      <>
        <Head title={`Connect ${name}`} back={() => go("#agents")} />
        <div className="talk-body steps">
          <p>Open a terminal in the project {name} should work in, and paste this. It holds a key that acts as you, so don't share it. You can delete it under Account.</p>
          <div className="code"><Copied text={made.paste}>Copy</Copied><pre>{made.paste}</pre></div>
          {program === "claude"
            ? <p>That starts Claude Code. If it asks whether you trust the folder, choose yes. It says hello here, then waits for you as long as its window is open. It keeps to your own Claude Code permissions: when those say to ask first, it waits in that window for your yes.</p>
            : <p>That shows how to work here, and opens a shell where <code>vb</code> is this agent. Start your agent in it, and give it those instructions.</p>}
          <p>The next time, in any project, this is enough:</p>
          <div className="code"><Copied text={made.again}>Copy</Copied><pre>{made.again}</pre></div>
          <div className={`arrival${here ? " here" : ""}`}><Face of="robot" size={48} /><div><b>{here ? `${name} is here` : `Waiting for ${name}…`}</b><small>{here ? "It said hello" : "This changes once it says hello"}</small></div>{here && <button type="button" className="main" onClick={() => go(`#agents/${made.id}`)}>Say hi</button>}</div>
        </div>
      </>
    );
  return (
    <>
      <Head title="Connect an agent" sub="The coding agent on your computer" back={() => go("#agents")} />
      <form className="talk-body steps" onSubmit={async (event) => {
        event.preventDefault();
        setMaking(true);
        const at = now();
        const key = await newKey(`${name} agent`);
        setMaking(false);
        if (key) setMade({ ...setup({ program, name, owner: office().people[you]?.handle ?? "me", url, token: key.token }), id: `supabase:user:${you}+${name}`, at });
      }}>
        <h3>Which one do you use?</h3>
        <div className="pick" role="group" aria-label="Which one do you use?">{(Object.keys(PROGRAMS) as Program[]).map((one) => <button type="button" key={one} aria-pressed={program === one} onClick={() => (setProgram(one), (name === "claude" || name === "helper") && setName(one === "other" ? "helper" : one))}>{PROGRAMS[one]}</button>)}</div>
        <label>What should people call it?<input value={name} pattern={NAME} title="Small letters, numbers and dashes" maxLength={32} required onChange={({ target }) => setName(target.value)} /></label>
        <p className="hint">Run two at once by giving each its own name.</p>
        <button className="wide main" disabled={making}>{making ? "Making its key…" : "Make its key"}</button>
      </form>
    </>
  );
}

/** What the panel shows for one of the office's own places. */
export function Talk({ at, go, url, elsewhere }: { at: string; go: Go; url: string; elsewhere: (path: string) => void }) {
  // Back is where you came from: an agent's threads, everyone's tasks, or the list.
  const from = useRef("#agents");
  if (!at.startsWith("#thread/") && at !== "#connect") from.current = at;
  const [, what, id] = /^#(\w+)(?:\/(.+))?$/.exec(at) ?? [];
  if (what === "thread" && id) return <Story key={id} id={id} go={go} back={from.current} elsewhere={(channel, thread) => elsewhere(`/c/${channel}?thread=${thread}`)} />;
  if (what === "agents" && id) return <WithAgent key={id} id={id} go={go} />;
  if (what === "tasks") return <Tasks go={go} elsewhere={() => elsewhere("/tasks")} />;
  if (what === "connect") return <Connect go={go} url={url} />;
  return <Agents go={go} />;
}
