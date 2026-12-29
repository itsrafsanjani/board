import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { personOf, plain, useAgents, type Agent } from "./agents.ts";
import { useCalls } from "./calls.ts";
import { now } from "./clock.ts";
import { labels } from "./labels.ts";
import { emote as throwEmoji, modelOf, useOffice } from "./office.ts";
import type { Someone } from "./protocol.ts";
import { Person, type Gesture } from "./Person.tsx";

// Who's in the office, drawn: people, their agents, what they say, and the wall of tasks.

const DOING: Record<Agent["doing"], string> = { idle: "free", working: "working", knocking: "needs an answer", asking: "asking", asleep: "asleep" };

function Above({ id, name, you, dot, sub }: { id: string; name: string; you?: boolean; dot: string; sub?: string | undefined }) {
  const bubble = useOffice((s) => s.bubbles[id]);
  const emotes = useOffice((s) => s.emotes);
  const mic = useCalls((s) => (you ? s.mic !== null : s.calls[id]?.connected && s.calls[id]?.mic));
  return (
    <div className="above">
      {emotes.filter((one) => one.id === id).map(({ key, emoji }) => <span key={key} className="flying">{emoji}</span>)}
      {bubble && <div className="bubble">{bubble.text}</div>}
      <div className={`tag${you ? " you" : ""}`}><i className={`dot ${dot}`} />{name}{mic && <span className="live-mic" title="Microphone on" />}</div>
      {sub && <small>{sub}</small>}
    </div>
  );
}

function One({ person, onPick }: { person: Someone; onPick: (id: string) => void }) {
  const mine = useOffice((s) => s.you === person.id);
  const waving = useOffice((s) => s.emotes.some(({ id }) => id === person.id));
  return (
    <Person look={modelOf(person)} colors={person.look.colors} walk={person.walk} gesture={waving ? "emote-yes" : "idle"} dim={person.status === "focus" && !mine} onClick={() => onPick(person.id)}
      tag={<Above id={person.id} name={person.handle} you={mine} dot={person.status} sub={person.note || undefined} />} />
  );
}

function Robot({ agent, onPick }: { agent: Agent; onPick: (id: string) => void }) {
  const [cheering, setCheering] = useState(false);
  useEffect(() => {
    const left = agent.cheer + 5000 - now();
    if (left <= 0 || left > 6000) return;
    setCheering(true);
    throwEmoji(agent.id, "🎉");
    const done = setTimeout(() => setCheering(false), left);
    return () => clearTimeout(done);
  }, [agent.id, agent.cheer]);
  const present = useOffice((s) => s.people[personOf(agent.owner)]?.handle);
  const known = useAgents((s) => s.names[agent.owner]);
  const owner = present ?? known;
  const gesture: Gesture = cheering ? "jump" : agent.doing === "knocking" ? "interact-right" : agent.doing === "asking" ? "emote-yes" : "idle";
  const sub = agent.doing === "working" && agent.task ? agent.task.text : agent.doing === "idle" ? undefined : DOING[agent.doing];
  return (
    <Person look="robot" walk={agent.walk} gesture={gesture} dim={agent.doing === "asleep"} height={1.2} onClick={() => onPick(agent.id)}
      tag={<Above id={agent.id} name={owner ? `${owner}'s ${agent.name}` : agent.name} dot={agent.doing} sub={sub && sub.length > 34 ? `${sub.slice(0, 33)}…` : sub} />} />
  );
}

/** The board's tasks on the back wall: how many stand where, big enough to see from your desk, and the newest of each up close. */
function TaskWall({ onOpen }: { onOpen: () => void }) {
  const tasks = useAgents((s) => s.tasks);
  const names = useAgents((s) => s.names);
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1680, 640];
    const made = new CanvasTexture(canvas);
    made.colorSpace = SRGBColorSpace;
    made.anisotropy = 16;
    return made;
  }, []);
  useEffect(() => {
    const draw = (texture.image as HTMLCanvasElement).getContext("2d")!;
    const letters = (weight: number, size: number) => (draw.font = `${weight} ${size}px "Inter Variable", system-ui, sans-serif`);
    const cut = (text: string, most: number) => {
      let kept = text;
      while (draw.measureText(kept).width > most && kept.length > 1) kept = kept.slice(0, -1);
      return kept === text ? text : `${kept.trimEnd()}…`;
    };
    const all = Object.values(tasks).sort((a, b) => b.version - a.version);
    const of = (...states: string[]) => all.filter(({ task }) => states.includes(task.state));
    draw.fillStyle = "#1b1a48";
    draw.fillRect(0, 0, 1680, 640);
    draw.textBaseline = "alphabetic";
    [
      { title: "To do", color: "#a9b8ff", some: of("ready", "waiting") },
      { title: "Doing", color: "#ffc545", some: of("claimed", "blocked") },
      { title: "Done", color: "#5fe3b8", some: of("completed") },
    ].forEach(({ title, color, some }, i) => {
      const x = 56 + i * 548;
      draw.fillStyle = color;
      letters(800, 230), draw.fillText(String(some.length), x - 8, 222);
      const wide = draw.measureText(String(some.length)).width;
      letters(700, 58), draw.fillText(title, x + wide + 22, 222);
      some.slice(0, 3).forEach(({ text, task }, row) => {
        const y = 330 + row * 112;
        const who = task.claim ? (names[task.claim.actor] ?? task.claim.actor.split("+").at(-1)!) : "";
        draw.fillStyle = "#ffffff";
        letters(600, 37), draw.fillText(cut(plain(text), 480), x, y);
        draw.fillStyle = task.state === "blocked" ? "#ffa38c" : "#a5a4d8";
        letters(500, 29), draw.fillText(cut(task.state === "blocked" ? `Needs an answer: ${plain(task.blocked?.reason ?? "")}` : task.state === "claimed" ? who : task.state === "waiting" ? "Waiting for another task" : task.state === "completed" ? plain(task.result ?? "Finished") : "Ready to take", 480), x, y + 42);
      });
    });
    texture.needsUpdate = true;
  }, [tasks, names, texture]);
  return (
    <group position={[18.05, 1.42, 0.06]} onClick={(event) => (event.stopPropagation(), event.delta < 6 && onOpen())}>
      <mesh castShadow><boxGeometry args={[5.5, 2.12, 0.1]} /><meshStandardMaterial color="#ffffff" roughness={0.6} /></mesh>
      <mesh position-z={0.056}><planeGeometry args={[5.34, 2.034]} /><meshBasicMaterial map={texture} toneMapped={false} /></mesh>
    </group>
  );
}

/** Keeps names off each other: whoever's lower on the screen keeps their place, and the ones above move up. */
function useClearNames(): void {
  const last = useRef(0);
  useFrame(({ clock }) => {
    if (clock.elapsedTime - last.current < 0.15) return;
    last.current = clock.elapsedTime;
    const names = [...labels.current.querySelectorAll<HTMLElement>(".above")].map((name) => {
      const { x, y } = name.parentElement!.getBoundingClientRect();
      const [w, h] = [name.offsetWidth, name.offsetHeight];
      return { name, left: x - 3, right: x + w + 3, bottom: y + h / 2, h };
    });
    const kept: typeof names = [];
    for (const one of names.sort((a, b) => b.bottom - a.bottom)) {
      const wanted = one.bottom;
      for (const other of kept) if (one.left < other.right && other.left < one.right && one.bottom > other.bottom - other.h && one.bottom - one.h < other.bottom) one.bottom = other.bottom - other.h - 1;
      kept.push(one);
      kept.sort((a, b) => b.bottom - a.bottom);
      one.name.style.setProperty("--up", `${Math.round(wanted - one.bottom)}px`);
    }
  });
}

export function World({ onPick, onTasks, target }: { onPick: (id: string) => void; onTasks: () => void; target: [number, number] | null }) {
  useClearNames();
  const people = useOffice((s) => s.people);
  const me = useOffice((s) => s.people[s.you]);
  const agents = useAgents((s) => s.agents);
  return (
    <>
      <TaskWall onOpen={onTasks} />
      {Object.values(people).map((person) => <One key={person.id} person={person} onPick={onPick} />)}
      {Object.values(agents).map((agent) => <Robot key={agent.id} agent={agent} onPick={onPick} />)}
      {target && me && (
        <mesh position={[target[0], 0.03, target[1]]} rotation-x={-Math.PI / 2}><ringGeometry args={[0.2, 0.28, 32]} /><meshBasicMaterial color="#5d5cf5" transparent opacity={0.9} /></mesh>
      )}
    </>
  );
}
