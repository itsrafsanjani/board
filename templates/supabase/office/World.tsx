import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { personOf, plain, useAgents, type Agent } from "./agents.ts";
import { useCalls } from "./calls.ts";
import { now } from "./clock.ts";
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
      <div className={`tag${you ? " you" : ""}`}><i className={`dot ${dot}`} />{name}{mic && <span className="live-mic" title="Microphone on" />}{sub && <small>{sub}</small>}</div>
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
  const sub = agent.doing === "working" && agent.task ? agent.task.text : DOING[agent.doing];
  return (
    <Person look="robot" walk={agent.walk} gesture={gesture} dim={agent.doing === "asleep"} height={1.2} onClick={() => onPick(agent.id)}
      tag={<Above id={agent.id} name={owner ? `${agent.name} · ${owner}` : agent.name} dot={agent.doing} sub={sub.length > 34 ? `${sub.slice(0, 33)}…` : sub} />} />
  );
}

/** The board's tasks on the back wall: what's ready, what's being done, and what's just been finished. */
function TaskWall({ onOpen }: { onOpen: () => void }) {
  const tasks = useAgents((s) => s.tasks);
  const names = useAgents((s) => s.names);
  const [lettered, again] = useState(0);
  // The letters are drawn, so they wait for their font.
  useEffect(() => void document.fonts.load("800 40px Nunito").then(() => again((n) => n + 1)), []);
  const invalidate = useThree((s) => s.invalidate);
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [1600, 560];
    const made = new CanvasTexture(canvas);
    made.colorSpace = SRGBColorSpace;
    made.anisotropy = 8;
    return made;
  }, []);
  useEffect(() => {
    const draw = (texture.image as HTMLCanvasElement).getContext("2d")!;
    const all = Object.values(tasks).sort((a, b) => b.version - a.version);
    const columns = [
      { title: "Ready", color: "#5f8fd0", some: all.filter(({ task }) => task.state === "ready" || task.state === "waiting") },
      { title: "In progress", color: "#e08a3c", some: all.filter(({ task }) => task.state === "claimed" || task.state === "blocked") },
      { title: "Done", color: "#5ba06a", some: all.filter(({ task }) => task.state === "completed") },
    ];
    draw.fillStyle = "#fbf4e8";
    draw.fillRect(0, 0, 1600, 560);
    const cut = (text: string, most: number) => {
      let kept = text;
      while (draw.measureText(kept).width > most && kept.length > 1) kept = kept.slice(0, -1);
      return kept === text ? text : `${kept.trimEnd()}…`;
    };
    columns.forEach(({ title, color, some }, i) => {
      const x = 34 + i * 516;
      draw.fillStyle = color;
      draw.beginPath(), draw.roundRect(x, 28, 498, 62, 16), draw.fill();
      draw.fillStyle = "#fff";
      draw.font = "800 38px Nunito, sans-serif";
      draw.textBaseline = "middle";
      draw.fillText(title, x + 22, 61);
      draw.textAlign = "right", draw.fillText(String(some.length), x + 474, 61), (draw.textAlign = "left");
      some.slice(0, 4).forEach(({ text, task }, row) => {
        const y = 106 + row * 110;
        draw.fillStyle = task.state === "blocked" ? "#fde3dc" : "#fffdf8";
        draw.beginPath(), draw.roundRect(x, y, 498, 98, 14), draw.fill();
        draw.fillStyle = "#3f2d20";
        draw.font = "700 33px Nunito, sans-serif";
        draw.fillText(cut(plain(text), 458), x + 20, y + 34);
        draw.fillStyle = task.state === "blocked" ? "#b4472e" : "#8b7461";
        draw.font = "700 25px Nunito, sans-serif";
        const who = task.claim ? (names[task.claim.actor] ?? task.claim.actor.split("+").at(-1)!) : "";
        draw.fillText(cut(task.state === "blocked" ? `Needs an answer: ${plain(task.blocked?.reason ?? "")}` : task.state === "claimed" ? who : task.state === "waiting" ? "waiting for another" : task.state === "completed" ? plain(task.result ?? "finished") : "up for grabs", 458), x + 20, y + 73);
      });
      if (some.length === 0) (draw.fillStyle = "#b9a694"), (draw.font = "700 28px Nunito, sans-serif"), draw.fillText("Nothing here", x + 20, 140);
    });
    texture.needsUpdate = true;
    invalidate();
  }, [tasks, names, texture, invalidate, lettered]);
  return (
    <group position={[18.2, 1.42, 0.06]} onClick={(event) => (event.stopPropagation(), event.delta < 6 && onOpen())} onPointerOver={() => (document.body.style.cursor = "pointer")} onPointerOut={() => (document.body.style.cursor = "")}>
      <mesh castShadow><boxGeometry args={[5.5, 2, 0.1]} /><meshStandardMaterial color="#8c5a3a" roughness={0.8} /></mesh>
      <mesh position-z={0.056}><planeGeometry args={[5.3, 1.86]} /><meshBasicMaterial map={texture} toneMapped={false} /></mesh>
    </group>
  );
}

export function World({ onPick, onTasks, target }: { onPick: (id: string) => void; onTasks: () => void; target: [number, number] | null }) {
  const people = useOffice((s) => s.people);
  const me = useOffice((s) => s.people[s.you]);
  const agents = useAgents((s) => s.agents);
  return (
    <>
      <TaskWall onOpen={onTasks} />
      {Object.values(people).map((person) => <One key={person.id} person={person} onPick={onPick} />)}
      {Object.values(agents).map((agent) => <Robot key={agent.id} agent={agent} onPick={onPick} />)}
      {target && me && (
        <mesh position={[target[0], 0.03, target[1]]} rotation-x={-Math.PI / 2}><ringGeometry args={[0.2, 0.28, 32]} /><meshBasicMaterial color="#e0703f" transparent opacity={0.8} /></mesh>
      )}
    </>
  );
}
