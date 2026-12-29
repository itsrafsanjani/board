// An agent's side of the office, on a real board in memory: the setup people paste, run by a shell as
// they'd run it, and what the page writes, heard through the CLI. Only npm and the agent are stand-ins.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { board } from "@vercel/board";
import { local } from "@vercel/board/backend-local";

const home = mkdtempSync(join(tmpdir(), "agents-"));
const bin = join(home, "stand-ins");
const cli = join(dirname(createRequire(import.meta.url).resolve("@vercel/board/package.json")), "dist", "cli.mjs");
const ADA = "supabase:user:id-ada";
const people: Record<string, string> = { "ada-key": "ada", "grace-key": "grace" };
let server: Server;
let url: string;

before(async () => {
  let team: ReturnType<typeof board>;
  server = createServer(async (asked, answer) => {
    const chunks: Buffer[] = [];
    for await (const chunk of asked) chunks.push(chunk as Buffer);
    const response = await team.fetch(new Request(new URL(asked.url!, url), { method: asked.method!, headers: asked.headers as Record<string, string>, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }));
    answer.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/board`;
  team = board({ backend: local({ memory: true }), url, basePath: "/board", authenticate: async ({ credential }) => {
    const handle = people[credential ?? ""];
    return handle ? { id: `supabase:user:id-${handle}`, kind: "person", handle } : null!;
  } });
  mkdirSync(bin);
  const stand = (name: string, script: string) => (writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`), chmodSync(join(bin, name), 0o755));
  stand("npm", `echo "$@" > "${home}/npm"`);
  stand("node", `exec "${process.execPath}" "$@"`);
  stand("vb", `exec "${process.execPath}" "${cli}" "$@"`);
  // The agent: says what it was started with, one argument a line.
  stand("claude", `printf '%s\\0' "$BOARD_URL" "$BOARD_TOKEN" "$BOARD_PROFILE" "$@" > "${home}/started"`);
});
after(() => {
  server.closeAllConnections(), server.close();
  rmSync(home, { recursive: true, force: true });
});

const env = { HOME: home, PATH: `${bin}:/usr/bin:/bin`, XDG_CONFIG_HOME: join(home, "config") };
const asClaude = () => ({ ...env, PATH: `${home}/.board/bin:${env.PATH}`, BOARD_URL: url, BOARD_TOKEN: "ada-key", BOARD_PROFILE: "claude" });
const vb = async (...args: string[]) => (await promisify(execFile)(join(bin, "vb"), args, { env: asClaude() })).stdout;
const call = (path: string, init: RequestInit = {}) => fetch(url + path, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: "Bearer ada-key" } });
const post = async (path: string, body: object) => (await (await call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()) as { message: { id: string }; task: { id: string } };
/** What board-listen shows, or null if it's still waiting after `ms`. */
function listen(ms: number): { heard: Promise<string | null> } {
  const child = spawn("/bin/sh", ["-c", "board-listen"], { env: asClaude(), detached: true, stdio: ["ignore", "pipe", "inherit"] });
  let said = "";
  child.stdout.on("data", (chunk) => (said += chunk));
  return { heard: new Promise((resolve) => {
    const late = setTimeout(() => (process.kill(-child.pid!), resolve(said || null)), ms);
    child.on("exit", () => (clearTimeout(late), resolve(said)));
  }) };
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("the setup keeps the key to its owner, and starts the agent as itself, told how to work", async () => {
  process.env.BOARD_VERSION = "1.2.3";
  const { setup } = await import("../office/setup.ts");
  const { paste, again } = setup({ program: "claude", name: "claude", owner: "ada", url, token: "ada-key" });
  // Typed into a shell, one of these is a command from its history.
  assert.ok(!paste.includes("!"));
  await promisify(execFile)("/bin/sh", ["-c", paste], { env });
  const file = join(home, ".board", "claude");
  assert.equal(statSync(file).mode & 0o777, 0o700);
  assert.equal(statSync(join(home, ".board")).mode & 0o777, 0o700);
  assert.match(readFileSync(join(home, "npm"), "utf8"), /@vercel\/board@1\.2\.3/);
  // The key is in the one file, and not in what the agent reads.
  assert.ok(!readFileSync(`${file}.md`, "utf8").includes("ada-key"));
  // The next time, by itself, with more of the agent's own flags.
  rmSync(join(home, "started"));
  await promisify(execFile)("/bin/sh", ["-c", `${again} --model small`], { env });
  const started = readFileSync(join(home, "started"), "utf8").split("\0").slice(0, -1);
  assert.deepEqual(started.slice(0, 3), [url, "ada-key", "claude"]);
  assert.match(started[3]!, /^Say hello to @ada in the board's agents channel/);
  assert.equal(started[started.indexOf("--append-system-prompt") + 1], readFileSync(`${file}.md`, "utf8").trimEnd());
  assert.deepEqual(started.slice(-2), ["--model", "small"]);
});

test("an agent hears what came while it was busy, then what comes, whole and once", async () => {
  const { message } = await post("/messages", { channel: "agents", text: `@[${ADA}+claude] before you listened` });
  assert.match((await listen(15_000).heard) ?? "", /before you listened/);
  const waiting = listen(20_000);
  await pause(2500);
  await post("/messages", { re: message.id, text: "and after" });
  assert.match((await waiting.heard) ?? "", /before you listened[^]*and after/);
  assert.equal(await listen(3000).heard, null);
});

test("what the office sends reaches the agent: a task, the answer to its question, and another try", async () => {
  // What the page has and Node doesn't.
  Object.assign(globalThis, { addEventListener: () => {} });
  const every = globalThis.setInterval;
  globalThis.setInterval = ((run: () => void, ms: number) => every(run, ms).unref()) as typeof setInterval;
  const [{ answer, watchAgents }, { giveTask, retryTask, startTalk }] = [await import("../office/agents.ts"), await import("../office/talk.ts")];
  await Promise.all([watchAgents({ call } as never), startTalk({ call } as never)]);
  const agent = `${ADA}+claude`;
  const id = (await giveTask(agent, "Paint the door", "agents"))!;
  assert.match((await listen(8000).heard) ?? "", /Paint the door/);
  // It asks, and is answered before it's listening again. It has never written in the thread.
  await vb("tasks", "claim", id);
  await vb("tasks", "block", id, "Which color?", "--kind", "needs_input");
  assert.ok(await answer(id, "Blue, please"));
  assert.match((await listen(8000).heard) ?? "", /Blue, please/);
  assert.match(await vb("tasks", "claim", id), /yours/);
  await vb("tasks", "fail", id, "No paint");
  await retryTask(id, agent);
  assert.match((await listen(8000).heard) ?? "", /try this again/);
  assert.match(await vb("tasks", "claim", id), /yours/);
  // And nothing's left over.
  assert.equal(await listen(3000).heard, null);
});
