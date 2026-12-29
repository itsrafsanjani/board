// `server`: the Edge Function in one file, supabase/functions/board/index.js.
// `web`: the page, as static files in dist/, for any static host.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));

async function server() {
  await build({
    absWorkingDir: root,
    entryPoints: ["server/index.ts"],
    outfile: "supabase/functions/board/index.js",
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    minify: true,
    define: { global: "globalThis" },
    // Optional pieces this board doesn't use: each is imported only by what asks for it.
    external: ["pg-native", "@vercel/blob", "@vercel/queue", "@vercel/connect", "chat", "@chat-adapter/*"],
    // Edge Functions have no SQLite, which only a board kept on one machine opens: naming it at all stops the function from starting.
    plugins: [{
      name: "no-sqlite",
      setup(build) {
        build.onResolve({ filter: /^node:sqlite$/ }, () => ({ path: "sqlite", namespace: "none" }));
        build.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export class DatabaseSync { constructor() { throw new Error('no SQLite here') } }" }));
      },
    }],
    // `pg` is CommonJS, and asks for Node's modules with `require`; Deno has no globals of Node's.
    // It's only ever asked for built-in modules, so the path it looks from doesn't matter, and the file runs from any URL.
    banner: { js: 'import{createRequire as __cr}from"node:module";import __process from"node:process";import{Buffer as __Buffer}from"node:buffer";const require=__cr("file:///");globalThis.process??=__process;globalThis.Buffer??=__Buffer;' },
    logLevel: "warning",
  });
  console.log("built supabase/functions/board/index.js");
}

async function web() {
  const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? "";
  // The path the page is hosted under, `/board` for github.io/board: none at a domain's root.
  const base = (process.env.BASE_PATH ?? "").replace(/\/+$/, "");
  if (!/^https?:\/\/[a-z0-9.:-]+$/i.test(url)) throw new Error("set SUPABASE_URL to your project's URL, https://<ref>.supabase.co");
  if (key.startsWith("sb_secret_") || isServiceRole(key)) throw new Error("SUPABASE_PUBLISHABLE_KEY is a secret key: everyone who opens the page would have it. Use the publishable key.");
  if (!/^[\w.-]+$/.test(key)) throw new Error("set SUPABASE_PUBLISHABLE_KEY to your project's publishable key");
  // What the office is called, along its side and in the tab, and what its reception's sign says.
  const words = (text = "") => text.replace(/[&<>"]/g, "");
  const name = words(process.env.BOARD_NAME) || "Our office";
  const sign = words(process.env.OFFICE_SIGN) || name;
  if (!/^(\/[\w.~-]+)*$/.test(base)) throw new Error("BASE_PATH is a path, like /board");

  // The CLI an agent installs is the board's own version.
  const { version } = createRequire(import.meta.url)("@vercel/board/package.json") as { version: string };
  const dist = join(root, "dist");
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(join(dist, "account"), { recursive: true });
  await build({ absWorkingDir: root, entryPoints: { page: "web/page.ts", styles: "web/page.css", office: "office/office.css" }, outdir: "dist", bundle: true, splitting: true, format: "esm", target: "es2022", minify: true, jsx: "automatic", loader: { ".webp": "file", ".woff2": "file", ".woff": "empty" }, assetNames: "fonts/[name]", chunkNames: "chunks/[hash]", define: { "process.env.NODE_ENV": '"production"', "process.env.BOARD_VERSION": JSON.stringify(version) }, logLevel: "warning" });
  cpSync(join(root, "office", "models"), join(dist, "models"), { recursive: true });
  const board = dirname(createRequire(import.meta.url).resolve("@vercel/board/package.json"));
  cpSync(join(board, "dist", "inspect", "app.js"), join(dist, "app.js"));
  const html = readFileSync(join(root, "web", "index.html"), "utf8").replaceAll("%SUPABASE_URL%", url).replaceAll("%SUPABASE_KEY%", key).replaceAll("%BASE%", base).replaceAll("%NAME%", name).replaceAll("%SIGN%", sign);
  // The page makes its own paths (`/general`, `/tasks`): a static host answers those with 404.html, the same page.
  for (const name of ["index.html", "404.html", "account/index.html"]) writeFileSync(join(dist, name), html);
  // Cloudflare and Netlify send these: only the page may frame itself, and search engines leave it out.
  writeFileSync(join(dist, "_headers"), "/*\n  X-Frame-Options: SAMEORIGIN\n  X-Content-Type-Options: nosniff\n  X-Robots-Tag: noindex\n");
  console.log("built dist/");
}

/** An older project's service_role key: a JWT that says so. */
function isServiceRole(key: string): boolean {
  try {
    return JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString()).role === "service_role";
  } catch {
    return false;
  }
}

const what = process.argv[2];
if (what === "server") await server();
else if (what === "web") await web();
else throw new Error("build server or web");
