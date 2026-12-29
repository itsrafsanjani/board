import type { Instance, SignalData } from "simple-peer";
import Peer from "simple-peer/simplepeer.min.js";
import { create } from "zustand";
import { notice, office, onOffice, tell, useOffice, whereIs, you } from "./office.ts";
import { roomAt, together } from "./world.ts";

// Talking to whoever's near, browser to browser. simple-peer does the calls, and the office's server
// passes on their set-up, and only between people in earshot of each other.

/** Each of you sends to each other one, so a conversation has an end to how many it holds. */
const MOST = 7;
const ICE = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

export type Kind = "camera" | "screen";
type Call = { peer: Instance; connected: boolean; streams: Record<string, MediaStream>; kinds: Record<string, Kind>; mic: boolean };
type Calls = { mic: MediaStreamTrack | null; camera: MediaStream | null; screen: MediaStream | null; calls: Record<string, Call>; full: boolean };
export const useCalls = create<Calls>(() => ({ mic: null, camera: null, screen: null, calls: {}, full: false }));
const { getState: talk, setState: set } = useCalls;

/** What you send: one stream of your voice and face, so they stay together, and one of your screen. */
const voice = new MediaStream();
const tries = new Map<string, { count: number; after: number }>();

const describe = () => {
  const { mic, camera, screen } = talk();
  return JSON.stringify({ kinds: { ...(camera ? { [voice.id]: "camera" } : {}), ...(screen ? { [screen.id]: "screen" } : {}) }, mic: mic !== null });
};
const tellAll = () => {
  for (const { peer, connected } of Object.values(talk().calls)) if (connected) peer.send(describe());
};
const change = (id: string, next: Partial<Call>) => set((s) => (s.calls[id] ? { calls: { ...s.calls, [id]: { ...s.calls[id]!, ...next } } } : s));

function hangUp(id: string): void {
  const call = talk().calls[id];
  if (!call) return;
  set((s) => ({ calls: Object.fromEntries(Object.entries(s.calls).filter(([key]) => key !== id)) }));
  call.peer.destroy();
}

function ring(id: string): Call {
  const { screen } = talk();
  const peer = new Peer({ initiator: office().you < id, streams: [...(voice.getTracks().length > 0 ? [voice] : []), ...(screen ? [screen] : [])], config: { iceServers: ICE } });
  const call: Call = { peer, connected: false, streams: {}, kinds: {}, mic: false };
  set((s) => ({ calls: { ...s.calls, [id]: call } }));
  const mine = () => talk().calls[id]?.peer === peer;
  peer.on("signal", (data) => mine() && tell({ type: "signal", to: id, data }));
  peer.on("connect", () => {
    if (!mine()) return;
    tries.delete(id);
    change(id, { connected: true });
    peer.send(describe());
  });
  peer.on("data", (data) => {
    if (!mine()) return;
    try {
      const { kinds, mic } = JSON.parse(String(data)) as Pick<Call, "kinds" | "mic">;
      change(id, { kinds: kinds ?? {}, mic: mic === true });
    } catch {}
  });
  // A track at a time: a voice that's muted and back comes on a stream of the same name that simple-peer has seen.
  peer.on("track", (_, stream) => mine() && change(id, { streams: { ...talk().calls[id]!.streams, [stream.id]: stream } }));
  const over = () => {
    if (!mine()) return;
    const count = (tries.get(id)?.count ?? 0) + 1;
    tries.set(id, { count, after: Date.now() + 1500 * count });
    if (count === 3) notice(`Couldn't connect you and ${office().people[id]?.handle ?? "them"}. One of your networks may block calls.`);
    hangUp(id);
  };
  // Some networks drop a call's packets and never say so: waiting longer won't help.
  setTimeout(() => talk().calls[id]?.connected || over(), 20_000);
  peer.on("close", over);
  peer.on("error", over);
  return call;
}

/** Who you should be talking to, by where everyone stands. */
function company(): string[] {
  const me = you();
  if (!me || me.status === "focus" || office().link !== "in") return [];
  const here = whereIs(me.walk);
  const { calls } = talk();
  const heard = Object.values(office().people)
    .filter((one) => one.id !== me.id && one.status !== "focus" && together(here, whereIs(one.walk), calls[one.id] !== undefined))
    .map((one) => ({ id: one.id, far: Math.hypot(here[0] - whereIs(one.walk)[0], here[1] - whereIs(one.walk)[1]) + (calls[one.id] ? -1 : 0) }))
    .sort((a, b) => a.far - b.far);
  const full = heard.length > MOST;
  if (full !== talk().full) set({ full });
  return heard.slice(0, MOST).map(({ id }) => id);
}

function update(): void {
  const near = company();
  for (const id of Object.keys(talk().calls)) if (!near.includes(id)) hangUp(id);
  for (const id of near) if (!talk().calls[id] && office().you < id && (tries.get(id)?.after ?? 0) < Date.now()) ring(id);
}

/** How well you hear someone: all of it in a room, and less with each step out on the floor. */
export function loudness(id: string): number {
  const [me, them] = [you(), office().people[id]];
  if (!me || !them) return 0;
  const [a, b] = [whereIs(me.walk), whereIs(them.walk)];
  if (roomAt(a) !== null) return 1;
  return Math.max(0.15, Math.min(1, 1.35 - Math.hypot(a[0] - b[0], a[1] - b[1]) / 3.2));
}

const why = (error: unknown, what: string) =>
  notice((error as Error).name === "NotAllowedError" ? `Your browser didn't allow the ${what}. You can change that beside the address.` : `Couldn't use the ${what}: ${(error as Error).message}`);

function put(track: MediaStreamTrack): void {
  voice.addTrack(track);
  for (const { peer } of Object.values(talk().calls)) peer.addTrack(track, voice);
}
function drop(track: MediaStreamTrack): void {
  for (const { peer } of Object.values(talk().calls)) peer.removeTrack(track, voice);
  voice.removeTrack(track);
  track.stop();
}

export async function toggleMic(): Promise<void> {
  const { mic } = talk();
  if (mic) drop(mic), set({ mic: null });
  else
    try {
      const [track] = (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })).getAudioTracks();
      track!.onended = () => talk().mic === track && void toggleMic();
      put(track!), set({ mic: track! });
    } catch (error) {
      why(error, "microphone");
    }
  tellAll();
}

export async function toggleCamera(): Promise<void> {
  const { camera } = talk();
  if (camera) for (const track of camera.getTracks()) drop(track), set({ camera: null });
  else
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 360, frameRate: 20, facingMode: "user" } });
      const [track] = stream.getVideoTracks();
      track!.onended = () => talk().camera === stream && void toggleCamera();
      put(track!), set({ camera: stream });
    } catch (error) {
      why(error, "camera");
    }
  tellAll();
}

export async function toggleScreen(): Promise<void> {
  const { screen } = talk();
  if (screen) {
    for (const { peer } of Object.values(talk().calls)) peer.removeStream(screen);
    for (const track of screen.getTracks()) track.stop();
    set({ screen: null });
  } else
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 12 }, audio: false });
      stream.getVideoTracks()[0]!.onended = () => talk().screen === stream && void toggleScreen();
      set({ screen: stream });
      for (const { peer } of Object.values(talk().calls)) peer.addStream(stream);
    } catch (error) {
      // Closing the browser's own picker is an answer, not a problem.
      if ((error as Error).name !== "NotAllowedError") why(error, "screen");
    }
  tellAll();
}

export function startCalls(): void {
  onOffice((message) => {
    if (message.type !== "signal") return;
    const { from } = message;
    const data = message.data as SignalData;
    // An offer with no call here is theirs beginning. Anything else is left over from one that ended.
    const existing = talk().calls[from];
    if (!existing && (office().you < from || (data as { type?: string }).type !== "offer" || !company().includes(from))) return;
    try {
      (existing ?? ring(from)).peer.signal(data);
    } catch {
      hangUp(from);
    }
  });
  setInterval(update, 350);
  addEventListener("pagehide", () => Object.keys(talk().calls).forEach(hangUp));
  useOffice.subscribe((state, last) => state.link !== last.link && state.link !== "in" && Object.keys(talk().calls).forEach(hangUp));
}
