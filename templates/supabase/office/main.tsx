import { Armchair, Bot, Inbox, KeyRound, ListTodo, LogOut, MessageSquareText, Mic, MicOff, MonitorUp, Send, Shirt, Smile, Sofa, Users, Video, VideoOff, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { answer, crowd, knocksFor, plain, readAll, useAgents, watchAgents } from "./agents.ts";
import { loudness, startCalls, toggleCamera, toggleMic, toggleScreen, useCalls } from "./calls.ts";
import { Editor, useEditor } from "./Editor.tsx";
import { Designer } from "./Designer.tsx";
import { emote, enter, go, notice, office, onOffice, setStatus, tell, useOffice, whereIs, type Given } from "./office.ts";
import { STATUSES, type Someone, type Status } from "./protocol.ts";
import { standBy, straight, wayTo, type Seat } from "./routes.ts";
import { Scene } from "./Scene.tsx";
import { labels } from "./labels.ts";
import { knock, ping } from "./sounds.ts";
import { Face, Talk } from "./Talk.tsx";
import { countInbox, freshWith, ownerOf, startTalk, useTalk } from "./talk.ts";
import { World } from "./World.tsx";
import { isOpen, isTaken, placeOf, roomAt, together, ZONES, type Point } from "./world.ts";
import { now } from "./clock.ts";

const STATUS: Record<Status, { name: string; says: string }> = {
  available: { name: "Available", says: "People can walk up and talk" },
  busy: { name: "Busy", says: "You can talk, and it shows" },
  focus: { name: "Focus", says: "No calls, no waves, no sounds" },
};
const EMOJI = ["👋", "👍", "❤️", "😂", "🎉", "👏", "🤔", "☕"];

/** The free seat a click goes through, if there is one. The benches are the agents'. */
function seatUnder(over: Point[]): Seat | undefined {
  const { people, you, seats } = office();
  const others = Object.values(people).filter(({ id }) => id !== you).map(({ walk }) => walk);
  return seats
    .filter(({ item }) => item.kind !== "bench")
    .map((seat) => ({ seat, far: Math.min(...over.map(([x, z]) => Math.hypot(seat.at[0] - x, seat.at[1] - z))) }))
    .filter(({ seat, far }) => far < 0.4 && !isTaken(seat.at, others))
    .sort((a, b) => a.far - b.far)[0]?.seat;
}

/** Walks to a point, or into the seat that was clicked. */
export function walkTo(to: Point, over: Point[] = [to]): void {
  const { people, you, ground } = office();
  const me = people[you];
  if (!me) return;
  const seat = seatUnder(over);
  // The sky, or a room nobody goes in.
  if (!seat && !isOpen(to)) return;
  const way = wayTo(ground, whereIs(me.walk), seat?.at ?? to, seat);
  if (way) go(way);
}

/** Arrows and WASD, by the way the screen goes and not the floor. */
function useKeys(): void {
  useEffect(() => {
    const held = new Set<string>();
    const ways: Record<string, Point> = { ArrowUp: [-1, -1], w: [-1, -1], ArrowDown: [1, 1], s: [1, 1], ArrowLeft: [-1, 1], a: [-1, 1], ArrowRight: [1, -1], d: [1, -1] };
    const nameOf = (event: KeyboardEvent) => (event.key.length === 1 ? event.key.toLowerCase() : event.key);
    const step = () => {
      const { people, you, ground } = office();
      const me = people[you];
      if (!me) return;
      const [x, z] = [...held].reduce<Point>(([x, z], key) => [x + ways[key]![0], z + ways[key]![1]], [0, 0]);
      const from = whereIs(me.walk);
      const length = Math.hypot(x, z);
      const path = length === 0 ? [from] : straight(ground, from, [x / length, z / length]);
      if (path.length > 1 || placeOf(me.walk, now()).moving) go({ path });
    };
    const down = (event: KeyboardEvent) => {
      const key = nameOf(event);
      if (!ways[key] || event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement).closest("input, textarea, select")) return;
      event.preventDefault();
      if (!held.has(key)) held.add(key), step();
    };
    const up = (event: KeyboardEvent) => void (held.delete(nameOf(event)) && step());
    const drop = () => void (held.size > 0 && (held.clear(), step()));
    // A held key goes on past the end of its first stretch.
    const on = setInterval(() => {
      const me = office().people[office().you];
      if (held.size > 0 && me && !placeOf(me.walk, now()).moving) step();
    }, 120);
    addEventListener("keydown", down), addEventListener("keyup", up), addEventListener("blur", drop);
    return () => (clearInterval(on), removeEventListener("keydown", down), removeEventListener("keyup", up), removeEventListener("blur", drop));
  }, []);
}

function Sees({ stream, mirror }: { stream: MediaStream; mirror?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => void (video.current!.srcObject = stream), [stream]);
  return <video ref={video} autoPlay playsInline muted className={mirror ? "mirror" : ""} />;
}
function Hears({ id, stream }: { id: string; stream: MediaStream }) {
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const element = audio.current!;
    element.srcObject = stream;
    const play = () => void element.play().catch(() => addEventListener("pointerdown", play, { once: true }));
    play();
    const fade = setInterval(() => void (element.volume = loudness(id)), 200);
    return () => clearInterval(fade);
  }, [id, stream]);
  return <audio ref={audio} autoPlay />;
}

function Tiles() {
  const { calls, camera, screen, full } = useCalls();
  const people = useOffice((s) => s.people);
  const [big, setBig] = useState<string | null>(null);
  const near = Object.entries(calls).filter(([id]) => people[id]);
  if (near.length === 0 && !camera && !screen) return null;
  const tile = (key: string, stream: MediaStream | undefined, name: string, of: Parameters<typeof Face>[0]["of"], extra = "", muted = false) => (
    <button type="button" key={key} className={`tile ${extra}${big === key && stream ? " big" : ""}`} onClick={() => setBig(big === key ? null : key)} title={stream ? "Make bigger" : name}>
      {stream ? <Sees stream={stream} mirror={extra === "me"} /> : <Face of={of} size={72} />}
      <span>{name}{muted && <MicOff size={12} />}</span>
    </button>
  );
  const me = people[office().you];
  return (
    <div className="tiles">
      {camera && me && tile("me", camera, "You", me, "me")}
      {near.flatMap(([id, call]) => {
        const of = (kind: string) => Object.values(call.streams).find((stream) => call.kinds[stream.id] === kind);
        const [face, theirs] = [of("camera"), of("screen")];
        return [
          ...(theirs ? [tile(`${id} screen`, theirs, `${people[id]!.handle}'s screen`, "robot", "screen")] : []),
          tile(id, face, call.connected ? people[id]!.handle : `${people[id]!.handle}, connecting`, people[id]!, "", call.connected && !call.mic),
        ];
      })}
      {near.flatMap(([id, call]) => Object.values(call.streams).map((stream) => <Hears key={`${id} ${stream.id}`} id={id} stream={stream} />))}
      {full && <p className="full">This is as many as one conversation holds. Step away to make room.</p>}
    </div>
  );
}

function Knocks({ open, except }: { open: (id: string) => void; except: string | null }) {
  const you = useOffice((s) => s.you);
  const quiet = useOffice((s) => s.people[s.you]?.status === "focus");
  const state = useAgents();
  const waiting = knocksFor(state, you);
  const heard = useRef<Set<string> | null>(null);
  useEffect(() => {
    const fresh = waiting.filter(({ id, version }) => !heard.current?.has(`${id} ${version}`));
    if (fresh.length > 0 && !quiet) knock();
    heard.current = new Set(waiting.map(({ id, version }) => `${id} ${version}`));
  }, [waiting.map(({ id, version }) => `${id} ${version}`).join()]);
  // The one that's open beside the office is answered there.
  const shown = waiting.filter(({ id }) => id !== except);
  if (shown.length === 0) return null;
  return (
    <div className="knocks">
      {shown.slice(0, 3).map((root) => {
        const by = state.blockers[root.id];
        return <Knock key={root.id} id={root.id} who={by ? (state.agents[by]?.name ?? "Your agent") : "Your agent"} asks={plain(root.task.blocked?.reason ?? "")} about={plain(root.text)} open={() => open(root.id)} />;
      })}
      {shown.length > 3 && <p>and {shown.length - 3} more in Tasks</p>}
    </div>
  );
}
function Knock({ id, who, asks, about, open }: { id: string; who: string; asks: string; about: string; open: () => void }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  return (
    <form className="card knock" onSubmit={async (event) => (event.preventDefault(), setSending(true), await answer(id, text.trim()), setSending(false))}>
      <header><Face of="robot" size={44} /><div><b>{who} needs an answer</b><small>{about}</small></div></header>
      <p>{asks}</p>
      <textarea rows={2} autoComplete="off" placeholder="Your answer" value={text} onChange={(event) => setText(event.target.value)} aria-label={`Answer ${who}`} onKeyDown={(event) => event.key === "Enter" && !event.shiftKey && text.trim() && (event.preventDefault(), event.currentTarget.form!.requestSubmit())} />
      <footer><button type="button" onClick={open}>Open thread</button><button className="main" disabled={sending || !text.trim()}>{sending ? "Sending…" : "Answer"}</button></footer>
    </form>
  );
}

function Picked({ id, close, show }: { id: string; close: () => void; show: (path: string) => void }) {
  const person = useOffice((s) => s.people[id]);
  const { agents, tasks, names } = useAgents();
  const agent = agents[id];
  const mine = useOffice((s) => s.you === id);
  if (!person && !agent) return null;
  const root = agent?.task ? tasks[agent.task.id] : undefined;
  const at = person ? roomAt(whereIs(person.walk)) : null;
  return (
    <div className="card picked">
      <button type="button" className="close" aria-label="Close" onClick={close}><X size={16} /></button>
      <header><Face of={person ?? "robot"} size={56} /><div><b>{person?.handle ?? agent!.name}</b><small>{person ? `${STATUS[person.status].name}${at ? `, in ${ZONES.find((zone) => zone.id === at)!.name}` : ""}` : ownerOf(id) === `supabase:user:${office().you}` ? "Your agent" : `${names[agent!.owner] ?? "Someone"}'s agent`}</small></div></header>
      {person?.note && <p>{person.note}</p>}
      {agent && <p>{agent.doing === "working" ? `Working on: ${agent.task?.text}` : agent.doing === "knocking" ? `Waiting for an answer about: ${agent.task?.text}` : agent.doing === "asking" ? "Talking to a colleague" : agent.doing === "asleep" ? "Quiet for a while. It gets your message when it next looks at the board" : "Free for its next task"}</p>}
      <footer>
        {person && !mine && <><button type="button" onClick={() => (tell({ type: "wave", to: id }), notice(`You waved at ${person.handle}`))}>Wave</button><button type="button" className="main" onClick={() => { const spot = standBy(office().ground, person.walk.path.at(-1)!, crowd(office().you)); if (spot) walkTo(spot); close(); }}>Walk over</button></>}
        {root && <button type="button" onClick={() => show(`#thread/${root.id}`)}>Open its task</button>}
        {agent && <button type="button" className="main" onClick={() => (show(`#agents/${id}`), close())}>Message</button>}
      </footer>
    </div>
  );
}

let given: Given;
/** Where the panel is: a path of the board's own page, or with a #, one of the office's. */
type Side = string;

function App() {
  const link = useOffice((s) => s.link);
  const items = useOffice((s) => s.items);
  const me = useOffice((s) => s.people[s.you]);
  const people = useOffice((s) => s.people);
  const notices = useOffice((s) => s.notices);
  const { mic, camera, screen } = useCalls();
  const agents = useAgents((s) => s.agents);
  const unread = useAgents((s) => s.unread);
  const [side, setSide] = useState<string | null>(() => (matchMedia("(max-width: 800px)").matches ? null : localStorage.getItem("office.side")));
  const [sheet, setSheet] = useState<"people" | "you" | "emoji" | "look" | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [target, setTarget] = useState<Point | null>(null);
  const [text, setText] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const first = useRef(`${given.base}/classic${side?.startsWith("/") ? side : "/"}`);
  const editing = useEditor((s) => s.draft !== null);
  useKeys();

  const show = useCallback((path: Side) => {
    setSide(path), setSheet(null);
    if (path.startsWith("#")) return;
    readAll();
    frame.current?.contentWindow?.postMessage({ go: `${given.base}/classic${path}` }, location.origin);
  }, []);
  useEffect(() => (side === null || /^(\/c\/|#thread|#connect)/.test(side) ? localStorage.removeItem("office.side") : localStorage.setItem("office.side", side)), [side]);
  // What you read in the panel's own page is read here too.
  useEffect(() => (side === null || side.startsWith("/") ? countInbox() : undefined), [side]);
  useEffect(() => void (side?.startsWith("/") && unread > 0 && readAll()), [side, unread]);
  useEffect(() => onOffice((message) => {
    if (message.type !== "wave") return;
    const one = office().people[message.id];
    if (one) ping(), notice(`${one.handle} waved at you 👋`), emote(message.id, "👋");
  }), []);
  // The ring is where you're headed, until you're there.
  useEffect(() => {
    const end = me?.walk.path.at(-1) ?? null;
    const left = me ? placeOf(me.walk, now()) : null;
    setTarget(left?.moving ? end : null);
    if (!me || !left?.moving) return;
    const done = setInterval(() => void (!placeOf(me.walk, now()).moving && (setTarget(null), clearInterval(done))), 150);
    return () => clearInterval(done);
  }, [me?.walk]);

  const desk = items.find(({ owner }) => owner === me?.id);
  const speak = (event: React.FormEvent) => {
    event.preventDefault();
    if (text.trim() === "" || !me) return;
    tell({ type: "say", text: text.trim() });
    setText("");
    const here = whereIs(me.walk);
    if (!Object.values(people).some((one) => one.id !== me.id && together(here, whereIs(one.walk), true))) notice("Nobody's near enough to hear that.");
  };
  const tool = (key: string, label: string, icon: React.ReactNode, on: boolean, run: () => void) => (
    <button type="button" key={key} className={`tool${on ? " on" : ""}`} title={label} aria-label={label} aria-pressed={on} onClick={run}>{icon}</button>
  );
  const place = (label: string, icon: React.ReactNode, on: boolean, run: () => void, count = 0) => (
    <button type="button" className={`place${on ? " on" : ""}`} aria-label={label} aria-pressed={on} onClick={run}><i>{icon}{count > 0 && <em>{count > 99 ? "99+" : count}</em>}</i>{label}</button>
  );
  const toggle = (path: string) => () => (opened(path) ? setSide(null) : show(path));
  const open = (what: typeof sheet) => () => setSheet(sheet === what ? null : what);
  const opened = (path: string) => side === path || (path === "#agents" && /^#(agents|thread|connect)/.test(side ?? ""));
  const news = useTalk();
  const held = useAgents();
  // Threads where an agent has a question for you, or has written something you haven't read.
  const waiting = me ? new Set([...knocksFor(held, me.id).map(({ id }) => id), ...freshWith(news)]).size : 0;
  // And the inbox counts the rest.
  const inbox = Math.max(0, news.inbox - freshWith(news).length);

  return (
    <div className={`office${side !== null && !editing ? " with-side" : ""}`}>
      <nav className="rail" aria-label="Office">
        <span className="mark" title={document.title}><Send size={19} strokeWidth={2.4} /></span>
        {place("Agents", <Bot size={21} />, opened("#agents"), toggle("#agents"), waiting)}
        {place("Inbox", <Inbox size={21} />, opened("/"), toggle("/"), inbox)}
        {place("Chat", <MessageSquareText size={21} />, opened("/activity"), toggle("/activity"), unread)}
        {place("Tasks", <ListTodo size={21} />, opened("#tasks"), toggle("#tasks"))}
        {place("People", <Users size={21} />, sheet === "people", open("people"), Object.keys(people).length)}
        <span className="gap" />
        {me?.role === "admin" && place("Furnish", <Sofa size={21} />, editing, () => (editing ? Editor.stop() : (setSheet(null), setPicked(null), Editor.start())))}
        {me && <button type="button" className={`portrait${sheet === "you" ? " on" : ""}`} aria-label="You" aria-pressed={sheet === "you"} onClick={open("you")}><Face of={me} size={42} /><i className={`dot ${me.status}`} /></button>}
      </nav>
      <div className="floor">
        <Scene items={items} follow={editing ? null : (me?.walk ?? null)} onFloor={editing ? undefined : (at, over) => (setPicked(null), setSheet(null), walkTo(at, over))} onHover={editing ? undefined : (over) => void (document.body.style.cursor = seatUnder(over) ? "pointer" : "")}>
          <World onPick={(id) => !editing && setPicked(id)} onTasks={() => show("#tasks")} target={target} />
          <Editor.InScene />
        </Scene>
        <div className="labels" ref={(layer) => void (layer && (labels.current = layer))} />
        {!editing && <Tiles />}
        {!editing && <Knocks open={(id) => show(`#thread/${id}`)} except={side?.startsWith("#thread/") ? side.slice(8) : null} />}
        <div className="notices" role="status">{notices.map(({ key, text }) => <p key={key}>{text}</p>)}</div>
        {picked && !editing && <Picked id={picked} close={() => setPicked(null)} show={show} />}

        {!editing && (
          <div className="bar">
            {tool("mic", mic ? "Mute" : "Turn on your microphone", mic ? <Mic size={20} /> : <MicOff size={20} />, mic !== null, () => void toggleMic())}
            {tool("camera", camera ? "Stop your camera" : "Turn on your camera", camera ? <Video size={20} /> : <VideoOff size={20} />, camera !== null, () => void toggleCamera())}
            {"getDisplayMedia" in (navigator.mediaDevices ?? {}) && tool("screen", screen ? "Stop sharing" : "Share your screen", <MonitorUp size={20} />, screen !== null, () => void toggleScreen())}
            <form onSubmit={speak}><input value={text} maxLength={280} placeholder="Say something to people nearby" aria-label="Say something to people nearby" onChange={(event) => setText(event.target.value)} onKeyDown={(event) => event.key === "Escape" && event.currentTarget.blur()} /></form>
            {tool("emoji", "React", <Smile size={20} />, sheet === "emoji", () => setSheet(sheet === "emoji" ? null : "emoji"))}
            {desk && tool("desk", "Go to your desk", <Armchair size={20} />, false, () => { const seat = office().seats.find(({ item }) => item.id === desk.id); if (seat) walkTo(seat.at); })}
          </div>
        )}

        {sheet === "emoji" && <div className="card emoji">{EMOJI.map((emoji) => <button type="button" key={emoji} onClick={() => tell({ type: "emote", emoji })}>{emoji}</button>)}</div>}
        {sheet === "you" && me && (
          <div className="card yours">
            <header><Face of={me} size={56} /><div><b>{me.handle}</b><small>{given.member.email}</small></div></header>
            {STATUSES.map((status) => <button type="button" key={status} className={me.status === status ? "on" : ""} onClick={() => (setStatus(status, me.note), setSheet(null))}><i className={`dot ${status}`} /><span><b>{STATUS[status].name}</b><small>{STATUS[status].says}</small></span></button>)}
            <form onSubmit={(event) => (event.preventDefault(), setStatus(me.status, String(new FormData(event.currentTarget).get("note"))), setSheet(null))}><input name="note" maxLength={60} defaultValue={me.note} placeholder="What are you up to?" aria-label="What are you up to?" /><button className="main">Set</button></form>
            <hr />
            <button type="button" onClick={() => setSheet("look")}><Shirt size={18} />Change your character</button>
            <a href={`${given.base}/account`}><KeyRound size={18} />Account, tokens, and members</a>
            <button type="button" onClick={() => void given.signOut().then(() => location.reload())}><LogOut size={18} />Sign out</button>
          </div>
        )}
        {sheet === "people" && (
          <div className="card list">
            <h2>In the office</h2>
            {Object.values(people).sort((a, b) => a.handle.localeCompare(b.handle)).map((one) => <button type="button" key={one.id} onClick={() => (setPicked(one.id), setSheet(null))}><Face of={one} /><span><b>{one.handle}{one.id === me?.id && " (you)"}</b><small>{one.note || STATUS[one.status].name}</small></span><i className={`dot ${one.status}`} /></button>)}
            {Object.keys(agents).length > 0 && <h2>Agents</h2>}
            {Object.values(agents).map((one) => <button type="button" key={one.id} onClick={() => (setPicked(one.id), setSheet(null))}><Face of="robot" /><span><b>{one.name}</b><small>{one.task?.text ?? (one.doing === "asleep" ? "Quiet" : "Free")}</small></span><i className={`dot ${one.doing}`} /></button>)}
          </div>
        )}
        {sheet === "look" && me && <Designer me={me} base={given.base} close={() => setSheet(null)} />}
        <Editor.Bar />

        {link !== "in" && (
          <div className="veil"><div className="card">
            {link === "connecting" && <><b>Opening the office…</b><p>If this takes long, check your connection.</p></>}
            {link === "elsewhere" && <><b>You're in the office in another tab</b><p>You can be in one place at a time.</p><button type="button" className="main" onClick={() => location.reload()}>Come in here instead</button></>}
            {link === "out" && <><b>You've been signed out</b><p>Sign in again to come back.</p><button type="button" className="main" onClick={() => void given.signOut().then(() => location.reload())}>Sign in</button></>}
          </div></div>
        )}
      </div>
      {/* Kept open while it's out of sight: the office hears the board through it. */}
      <aside className="side" aria-hidden={side === null || editing}>
        <button type="button" className="close" aria-label="Close the panel" onClick={() => setSide(null)}><X size={16} /></button>
        {side?.startsWith("#") && <div className="talk"><Talk at={side} go={show} url={given.boardUrl} elsewhere={show} /></div>}
        <iframe ref={frame} title="The board" src={first.current} className={side?.startsWith("#") ? "away" : ""} />
      </aside>
    </div>
  );
}

export function openOffice(from: Given): void {
  given = from;
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: `${from.base}/office.css` });
  const styled = new Promise((resolve) => (link.onload = link.onerror = resolve));
  document.head.append(link);
  // The office's signs are drawn, once, in its own letters.
  void styled.then(() => document.fonts.load('800 20px "Inter Variable"').catch(() => {})).then(() => createRoot(document.getElementById("root")!).render(<App />));
  enter(from), startCalls(), void watchAgents(from), void startTalk(from);
}
