// Puts the board on the Supabase project in SUPABASE_URL: its tables, its clock's secret,
// and its function. Safe to run again, after an upgrade say.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function run(command: string, args: string[]) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  const { status, error } = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(url)?.[1];
if (!ref) {
  console.error("deploy: set SUPABASE_URL in .env.local to your project's URL, https://<ref>.supabase.co");
  process.exit(1);
}
// The CLI's database commands act on the stack on your machine unless they're told which project.
const remote = `--remote=${ref}`;

run("node", ["scripts/build.ts", "server"]);
// `db query` and not `db push`: it goes over HTTPS, and a free project's database has only an IPv6
// address, which many networks can't reach. Every migration here is safe to run again.
const migrations = "supabase/migrations";
for (const file of readdirSync(migrations).filter((name) => name.endsWith(".sql")).sort())
  run("pnpm", ["exec", "supabase", "db", "query", remote, "--file", join(migrations, file)]);

// The clock's secret, new each time, goes to the function and to Vault, where the cron job reads it.
// Files, not arguments: other programs on this machine can read a command's arguments.
const secret = randomBytes(32).toString("base64url");
const files = mkdtempSync(join(tmpdir(), "board-"));
try {
  const env = join(files, "secrets.env");
  const sql = join(files, "vault.sql");
  writeFileSync(env, `BOARD_TICK_SECRET=${secret}\n`, { mode: 0o600 });
  writeFileSync(
    sql,
    `do $$ begin
  delete from vault.secrets where name in ('board_tick_url', 'board_tick_secret');
  perform vault.create_secret('${url}/functions/v1/board/-/tick', 'board_tick_url');
  perform vault.create_secret('${secret}', 'board_tick_secret');
end $$;\n`,
    { mode: 0o600 },
  );
  run("pnpm", ["exec", "supabase", "secrets", "set", "--env-file", env, remote]);
  run("pnpm", ["exec", "supabase", "functions", "deploy", "board", "--no-verify-jwt", "--use-api", remote]);
  run("pnpm", ["exec", "supabase", "db", "query", remote, "--file", sql]);
} finally {
  rmSync(files, { recursive: true, force: true });
}

// One tick, as the cron job sends it: it opens the board, so it reaches the database and makes the tables.
let said = "";
for (let attempt = 0; attempt < 5; attempt++) {
  if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 3_000));
  said = await fetch(`${url}/functions/v1/board/-/tick`, { method: "POST", headers: { "x-board-tick": secret } }).then(
    async (answer) => (answer.status === 204 ? "" : `${answer.status} ${await answer.text()}`),
    (error: Error) => error.message,
  );
  if (said === "") break;
}
if (said !== "") {
  console.error(`
deploy: the function is up, but the board didn't open: ${said}
Its logs say why: https://supabase.com/dashboard/project/${ref}/functions/board/logs
If they name a certificate, run this and deploy again: pnpm supabase secrets set BOARD_DB_TLS=off ${remote}`);
  process.exit(1);
}
console.log(`\nthe board is at ${url}/functions/v1/board\nadd its first admin: pnpm member add you@example.com --handle you --role admin`);
