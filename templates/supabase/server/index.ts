// The Edge Function. `pnpm build:server` bundles it to supabase/functions/board/index.js.
import pg from "pg";
import { createApp } from "./app.ts";
import { SUPABASE_CA } from "./ca.ts";
import { supabaseStorage } from "./storage.ts";

declare const Deno: { serve(handler: (request: Request) => Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void };

function need(name: string, value: string | undefined): string {
  if (!value) throw new Error(`the board needs ${name}, which Supabase sets for every function`);
  return value;
}

/** A key from the project's current ones (`{"default": "sb_…"}`), or the older single key. */
function key(current: string, older: string): string {
  const keys = JSON.parse(process.env[current] || "{}") as Record<string, string>;
  return need(current, keys.default ?? Object.values(keys)[0] ?? process.env[older]);
}

const supabaseUrl = need("SUPABASE_URL", process.env.SUPABASE_URL).replace(/\/+$/, "");
// Where the project is to the outside. On your machine the function reaches it at another address.
const publicUrl = (process.env.BOARD_PROJECT_URL || supabaseUrl).replace(/\/+$/, "");
const secretKey = key("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");

const database = new URL(need("SUPABASE_DB_URL", process.env.SUPABASE_DB_URL));
// `ssl` below says how to connect, and the URL's own word would replace it.
database.searchParams.delete("sslmode");

const pool = new pg.Pool({
  connectionString: database.href,
  // A hosted project's certificate is checked against Supabase's own authority. A stack on your machine has no TLS.
  ssl: supabaseUrl.startsWith("https:") && process.env.BOARD_DB_TLS !== "off" ? { ca: SUPABASE_CA } : false,
  // Every running function has a pool of its own, and a free database takes 60 connections in all.
  max: 3,
  idleTimeoutMillis: 10_000,
  // The board's tables have no schema in their names: this puts them in `board`, out of the Data API's reach.
  options: "-c search_path=board",
  // A pooler can drop that option, and the tables would then be made in `public`, for anyone to read:
  // a connection that isn't in `board` is never used.
  verify: (client: pg.PoolClient, done: (error?: Error) => void) => {
    client.query("select current_schema() as schema").then(
      ({ rows }) => done(rows[0]?.schema === "board" ? undefined : new Error("this connection isn't in the board schema: use the database's direct URL, and apply the migrations")),
      done,
    );
  },
} as pg.PoolConfig);
pool.on("error", () => {});

Deno.serve(
  createApp({
    pool,
    blob: supabaseStorage({ url: supabaseUrl, key: secretKey, bucket: "board-files" }),
    url: `${publicUrl}/functions/v1/board`,
    basePath: "/board",
    supabaseUrl,
    issuer: `${publicUrl}/auth/v1`,
    publishableKey: key("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"),
    secretKey,
    ownerKeys: [...Object.values(JSON.parse(process.env.SUPABASE_SECRET_KEYS || "{}") as Record<string, string>), process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""],
    // In Vault, where the cron job reads it too: `pnpm run deploy` puts it there.
    tickSecret: async () => (await pool.query("select decrypted_secret as secret from vault.decrypted_secrets where name = 'board_tick_secret'")).rows[0]?.secret,
    waitUntil: (task) => EdgeRuntime.waitUntil(task),
  }),
);
