import { board, HttpError } from "@vercel/board";
import { postgres, type BlobStore } from "@vercel/board/backend-postgres";
import type { Pool } from "pg";
import { adminRoutes } from "./admin.ts";
import { heldTo, identifier, same } from "./auth.ts";

export type AppOptions = {
  /** Its connections look in the `board` schema: see `poolFor` in index.ts. */
  pool: Pool;
  blob: BlobStore;
  /** The board's public URL, which clients use. */
  url: string;
  /** The path the board is at in the requests this gets: Supabase takes `/functions/v1` off. */
  basePath: string;
  supabaseUrl: string;
  issuer: string;
  publishableKey: string;
  /** The project's secret key, for its own APIs. */
  secretKey: string;
  /** Every secret key the project has: whoever holds one owns the project, and may manage members. */
  ownerKeys: readonly string[];
  /** What the clock sends. With none, `/-/tick` refuses everyone. */
  tickSecret: () => Promise<string | undefined>;
  /** Keeps work going after a response. */
  waitUntil: (task: Promise<unknown>) => void;
  /** How long each tick keeps its timers. Just under a minute, so the next one takes over. */
  tickMs?: number;
};

// Every credential is a header the page's code sends, and none is a cookie: another site's page has
// nothing to send, so any origin may ask, and the page can be hosted anywhere.
const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, accept, last-event-id, x-board-profile, x-board-can, x-board-filename",
  "access-control-expose-headers": "content-disposition, retry-after, etag",
  "access-control-max-age": "86400",
};

const refused = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });

/** The board, its members and tokens, and its clock, as one `fetch`. */
export function createApp(options: AppOptions): (request: Request) => Promise<Response> {
  const { pool, blob, basePath } = options;
  const identify = identifier(options);
  const admin = adminRoutes(options);

  const make = () => {
    const backend = postgres({ pool, blob, autoMigrate: true });
    const team = board({
      backend,
      url: options.url,
      basePath,
      // Free functions stop after 150 seconds: the feed ends before that, and the client picks it up again.
      streamMaxMs: 110_000,
      authenticate: async ({ credential }) => {
        const caller = credential === null ? null : await identify(credential);
        if (caller === null) throw new HttpError(401, "unauthorized", "sign in as a member of this board, or send a token one made");
        const { userId, handle } = caller.member;
        return { id: `supabase:user:${userId}`, kind: "person", handle };
      },
    });
    return { backend, team };
  };
  const { team } = make();

  /**
   * One minute of the board's timers. A board arms everything that's pending when it opens, so each
   * tick opens one of its own: what came due while no function ran goes out now, and what's due
   * before the next tick goes out on time. Two boards on one database never send the same thing twice.
   */
  async function tick(request: Request): Promise<Response> {
    const sent = request.headers.get("x-board-tick");
    if (request.method !== "POST" || !sent || !same(sent, await options.tickSecret())) return refused(403, "forbidden", "only the board's clock calls this");
    const own = make();
    await own.team.channels();
    options.waitUntil(new Promise((resolve) => setTimeout(resolve, options.tickMs ?? 50_000)).then(() => own.backend.close()));
    return new Response(null, { status: 204 });
  }

  async function answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const at = url.pathname.startsWith(basePath) ? url.pathname.slice(basePath.length) : url.pathname;
    const credential = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1]?.trim() ?? null;

    if (at === "/-/tick") return tick(request);
    if (at.startsWith("/-/")) {
      const owner = options.ownerKeys.some((key) => same(request.headers.get("x-board-owner-key"), key));
      return admin(request, at.slice(3), owner ? "owner" : credential === null ? null : await identify(credential));
    }

    // A role holds its member to what it allows through the board's own header, which only ever narrows.
    const headers = new Headers(request.headers);
    const caller = credential === null ? null : await identify(credential);
    if (caller) {
      const can = heldTo(caller.member.role, headers.get("x-board-can"));
      if (can === null) headers.delete("x-board-can");
      else headers.set("x-board-can", can);
    }
    return team.fetch(new Request(request, { headers }));
  }

  return async (request) => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    let response: Response;
    try {
      response = await answer(request);
    } catch (error) {
      console.error("[board]", error);
      response = refused(500, "internal", "something went wrong: see the function's logs");
    }
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
    return new Response(response.body, { status: response.status, headers });
  };
}
