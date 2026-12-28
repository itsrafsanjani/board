// The template on a real Supabase stack: `pnpm supabase start`, then `pnpm supabase functions serve`,
// as the README says, with the stack's URL and keys in .env.local. It adds its own members each run.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { before, test } from "node:test";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import pg from "pg";

const supabase = process.env.SUPABASE_URL!;
const publishable = process.env.SUPABASE_PUBLISHABLE_KEY!;
const secret = process.env.SUPABASE_SECRET_KEY!;
assert.match(supabase ?? "", /^http:\/\/(127\.0\.0\.1|localhost):/, "this test makes accounts and messages: run it against a stack on your machine");
const url = `${supabase}/functions/v1/board`;
const run = randomBytes(3).toString("hex");
const channel = `e2e-${run}`;

const ask = async (path: string, bearer: string | null, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
  const response = await fetch(url + path, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const owner = { "x-board-owner-key": secret };
const signIn = async (email: string, password: string): Promise<string> => {
  const response = await fetch(`${supabase}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: publishable, "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  const answer = await response.json();
  assert.equal(response.status, 200, JSON.stringify(answer));
  return answer.access_token;
};
const vb = join(dirname(createRequire(import.meta.url).resolve("@vercel/board/package.json")), "dist", "cli.mjs");
const cli = (token: string, ...args: string[]) => promisify(execFile)(process.execPath, [vb, ...args], { env: { ...process.env, BOARD_URL: url, BOARD_TOKEN: token } });

type Person = { id: string; email: string; password: string; session: string };
const people = {} as Record<"admin" | "member" | "viewer", Person>;

before(async () => {
  for (const role of ["admin", "member", "viewer"] as const) {
    const email = `${role}-${run}@example.com`;
    const added = await ask("/-/members", null, { body: { email, handle: `${role}-${run}`, role }, headers: owner });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    people[role] = { id: added.body.member.userId, email, password: added.body.password, session: await signIn(email, added.body.password) };
  }
});

const post = (bearer: string, text: string, headers?: Record<string, string>) => ask("/messages", bearer, { body: { channel, text }, ...(headers ? { headers } : {}) });

test("members write as themselves, and each other's messages are read back", async () => {
  const posted = await post(people.member.session, "hello");
  assert.equal(posted.status, 201, JSON.stringify(posted.body));
  const read = await ask(`/messages/${posted.body.message.id}`, people.viewer.session);
  assert.equal(read.status, 200);
  const message = read.body.root ?? read.body.message;
  assert.equal(message.text, "hello");
  assert.equal(message.author.handle, `member-${run}`);
});

test("nobody else gets in", async () => {
  const strangers: [string, string | null][] = [
    ["no credential", null],
    ["the publishable key", publishable],
    ["the secret key", secret],
    ["a made-up token", `board_${"a".repeat(43)}`],
    ["a session someone altered", people.admin.session.slice(0, -6) + "AAAAAA"],
  ];
  // Signed in to the project, and not a member of the board.
  const email = `stranger-${run}@example.com`;
  const made = await fetch(`${supabase}/auth/v1/admin/users`, { method: "POST", headers: { apikey: secret, "content-type": "application/json" }, body: JSON.stringify({ email, password: "a-password-of-theirs", email_confirm: true, user_metadata: { role: "admin" } }) });
  assert.equal(made.status, 200);
  strangers.push(["an account that's no member", await signIn(email, "a-password-of-theirs")]);

  for (const [who, bearer] of strangers) {
    assert.equal((await post(bearer!, "hi")).status, 401, who);
    assert.equal((await ask("/channels", bearer)).status, 401, who);
    assert.equal((await ask("/-/members", bearer)).status, 401, who);
  }
  // An account made outside the board isn't made a member by its email alone.
  assert.equal((await ask("/-/members", people.admin.session, { body: { email, handle: `s-${run}` } })).body.error.code, "account_exists");
});

test("a role is held to what it allows, whatever its caller asks for", async () => {
  assert.equal((await post(people.viewer.session, "no")).status, 403);
  assert.equal((await post(people.viewer.session, "no", { "x-board-can": "*=all" })).status, 403);
  const grant = { principals: [{ kind: "everyone" }], can: { [`${channel}/`]: ["read"] } };
  assert.equal((await ask("/grants", people.member.session, { body: grant })).status, 403);
  assert.equal((await ask("/grants", people.member.session, { body: grant, headers: { "x-board-can": "*=manage" } })).status, 403);
  assert.equal((await ask("/-/members", people.member.session)).status, 403);
  assert.equal((await ask(`/-/members/${people.member.id}`, people.member.session, { method: "PATCH", body: { role: "admin" } })).status, 403);
  assert.equal((await ask("/grants", people.admin.session)).status, 200);
});

test("an admin closes a channel to a member by their ID", async () => {
  const closed = `closed-${run}`;
  await ask("/messages", people.admin.session, { body: { channel: closed, text: "for admins" } });
  const made = await ask("/grants", people.admin.session, { body: { principals: [{ kind: "user", userId: people.member.id }], can: { [closed]: [] } } });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const seen = (await ask("/channels", people.member.session)).body.channels.map((one: { channel?: string; name?: string; path?: string }) => one.channel ?? one.name ?? one.path);
  assert.ok(seen.includes(channel) && !seen.includes(closed), String(seen));
});

test("a reset link's token sets a password once, and only an admin makes one", async () => {
  const email = `forgot-${run}@example.com`;
  const { body } = await ask("/-/members", people.admin.session, { body: { email, handle: `forgot-${run}` } });
  const path = `/-/members/${body.member.userId}/reset`;
  for (const [bearer, status] of [[people.member.session, 403], [people.viewer.session, 403], [null, 401]] as const) assert.equal((await ask(path, bearer, { method: "POST" })).status, status);

  const made = await ask(path, people.admin.session, { method: "POST" });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const headers = { apikey: publishable, "content-type": "application/json" };
  const use = () => fetch(`${supabase}/auth/v1/verify`, { method: "POST", headers, body: JSON.stringify({ type: "recovery", token_hash: made.body.token }) });
  const session = await (await use()).json();
  assert.equal(session.user.email, email);
  const changed = await fetch(`${supabase}/auth/v1/user`, { method: "PUT", headers: { ...headers, authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ password: "one-they-chose-themselves" }) });
  assert.equal(changed.status, 200);
  await signIn(email, "one-they-chose-themselves");
  assert.equal((await use()).status, 403);
});

test("a token works with vb, makes no other token, and ends with its deletion or its member's removal", async () => {
  const email = `leaver-${run}@example.com`;
  const added = await ask("/-/members", people.admin.session, { body: { email, handle: `leaver-${run}` } });
  const session = await signIn(email, added.body.password);
  const [one, two] = [await ask("/-/tokens", session, { body: { name: "one" } }), await ask("/-/tokens", session, { body: { name: "two" } })];

  const { stdout } = await cli(one.body.token, "post", channel, "from an agent", "--as", "claude");
  const { stdout: thread } = await cli(two.body.token, "read", stdout.trim(), "--json");
  assert.match(thread, /from an agent/);
  assert.match(thread, new RegExp(`leaver-${run}`));
  assert.equal((await ask("/-/tokens", one.body.token, { body: { name: "three" } })).status, 403);
  assert.ok(!JSON.stringify((await ask("/-/tokens", session)).body).includes(one.body.token));

  // Somebody else can't delete it.
  assert.equal((await ask(`/-/tokens/${two.body.id}`, people.admin.session, { method: "DELETE" })).status, 404);
  assert.equal((await ask(`/-/tokens/${one.body.id}`, session, { method: "DELETE" })).status, 200);
  assert.equal((await ask(`/-/members/${added.body.member.userId}`, people.admin.session, { method: "DELETE" })).status, 200);
  await new Promise((resolve) => setTimeout(resolve, 5_500));
  for (const bearer of [one.body.token, two.body.token, session]) assert.equal((await ask("/channels", bearer)).status, 401);
});

test("nothing is reachable around the board: not its tables, not its files", async () => {
  for (const bearer of [publishable, people.admin.session])
    for (const [profile, table] of [["public", "board_messages"], ["public", "app_members"], ["board", "board_messages"], ["board", "app_members"], ["board", "app_tokens"]]) {
      const response = await fetch(`${supabase}/rest/v1/${table}?select=*`, { headers: { apikey: publishable, "accept-profile": profile!, ...(bearer === publishable ? {} : { authorization: `Bearer ${bearer}` }) } });
      assert.ok(response.status >= 400, `${profile}.${table}: ${response.status}`);
    }
  const file = await fetch(`${url}/attachments`, { method: "POST", headers: { authorization: `Bearer ${people.member.session}`, "content-type": "text/plain", "x-board-filename": "note.txt" }, body: "a file" });
  assert.equal(file.status, 201);
  const { attachment } = await file.json();
  const sent = await ask("/messages", people.member.session, { body: { channel, text: "a file", attachments: [attachment.id] } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const read = await fetch(`${url}/attachments/${attachment.id}`, { headers: { authorization: `Bearer ${people.viewer.session}` } });
  assert.equal(await read.text(), "a file");
  assert.equal((await fetch(`${url}/attachments/${attachment.id}`)).status, 401);
  for (const path of [`public/board-files`, `authenticated/board-files`, `board-files`]) {
    const direct = await fetch(`${supabase}/storage/v1/object/${path}/board/attachments/${attachment.id}`, { headers: { apikey: publishable, authorization: `Bearer ${people.admin.session}` } });
    assert.ok(direct.status >= 400, `${path}: ${direct.status}`);
  }
});

test("a message reaches someone who's following", { timeout: 30_000 }, async () => {
  const stop = new AbortController();
  const feed = await fetch(`${url}/events?channel=${channel}`, { headers: { authorization: `Bearer ${people.viewer.session}`, accept: "text/event-stream" }, signal: stop.signal });
  assert.equal(feed.status, 200);
  const text = `live ${run}`;
  await post(people.member.session, text);
  let seen = "";
  for await (const chunk of feed.body!.pipeThrough(new TextDecoderStream())) if ((seen += chunk).includes(text)) break;
  assert.ok(seen.includes(text));
});

test("the clock takes only its own secret, and sends what no running function would", { timeout: 60_000 }, async () => {
  assert.equal((await ask("/-/tick", null, { body: {} })).status, 403);
  assert.equal((await ask("/-/tick", people.admin.session, { body: {}, headers: { "x-board-tick": "wrong" } })).status, 403);
  if (!process.env.BOARD_TICK_SECRET) return;
  const text = `later ${run}`;
  const made = await ask("/schedules", people.member.session, { body: { channel, text, in: "8s" } });
  assert.ok(made.status < 300, JSON.stringify(made.body));
  // Three clocks at once, on top of the function that took the request: it still goes out once.
  await Promise.all([1, 2, 3].map(() => ask("/-/tick", null, { body: {}, headers: { "x-board-tick": process.env.BOARD_TICK_SECRET! } })));
  await new Promise((resolve) => setTimeout(resolve, 14_000));
  const db = new pg.Client({ connectionString: process.env.BOARD_TEST_DB ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres" });
  await db.connect();
  const { rows } = await db.query("select count(*)::int as n from board.board_messages where text_lower = $1", [text]);
  await db.end();
  assert.equal(rows[0].n, 1);
});
