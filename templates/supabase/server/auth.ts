import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { parseCan, type Permission } from "@vercel/board/access";
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from "jose";
import type { Pool } from "pg";

export type Role = "admin" | "member" | "viewer";
export type Member = { userId: string; email: string; handle: string; role: Role };
/** A member, and whether they came with a session (signed in) or a token they made. */
export type Caller = { member: Member; by: "session" | "token" };

export const ROLES: readonly Role[] = ["admin", "member", "viewer"];

/** What each role may do in every channel, on top of what the board's own grants say. An admin is held to nothing. */
const MAY: Record<Role, readonly Permission[] | null> = {
  admin: null,
  member: ["read", "post", "react", "label"],
  viewer: ["read", "react"],
};

const IMPLIED: Partial<Record<Permission, readonly Permission[]>> = {
  react: ["read"],
  label: ["read"],
  sync: ["read"],
  manage: ["read", "post", "react", "label", "sync"],
};

/**
 * The `x-board-can` a request goes on with: what its caller asked to be held to, and never more than
 * the role allows. Null leaves the header out. One that doesn't parse stays as it is, for the board
 * to refuse, as it does with the same parser.
 */
export function heldTo(role: Role, asked: string | null): string | null {
  const may = MAY[role];
  if (may === null) return asked;
  if (asked === null) return `*=${may.join(",")}`;
  let can: ReturnType<typeof parseCan>;
  try {
    can = parseCan(asked);
  } catch {
    return asked;
  }
  return Object.entries(can as Record<string, "all" | readonly Permission[]>)
    .map(([pattern, given]) => {
      const wide = given === "all" ? may : given.flatMap((one) => [one, ...(IMPLIED[one] ?? [])]);
      return `${pattern}=${may.filter((one) => wide.includes(one)).join(",")}`;
    })
    .join(";");
}

const TOKEN = /^board_[A-Za-z0-9_-]{43}$/;
export const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => `board_${randomBytes(32).toString("base64url")}`;

/** Whether two secrets are the same, in a time that says nothing of where they differ. */
export function same(given: string | null, secret: string | undefined): boolean {
  if (!given || !secret) return false;
  return timingSafeEqual(createHash("sha256").update(given).digest(), createHash("sha256").update(secret).digest());
}

export type AuthOptions = {
  pool: Pool;
  /** The project's API, as the function reaches it. */
  supabaseUrl: string;
  /** Who the project's sessions say issued them: its public URL, with `/auth/v1`. */
  issuer: string;
  publishableKey: string;
};

/** How long a caller is remembered, so one request asks the database once. A member who's removed is out this much later. */
const KEPT_MS = 5_000;

/** Who a bearer credential is: a member with a session or a token, or null for anyone else. */
export function identifier(options: AuthOptions): (credential: string) => Promise<Caller | null> {
  const keys = createRemoteJWKSet(new URL(`${options.supabaseUrl}/auth/v1/.well-known/jwks.json`));
  const kept = new Map<string, { until: number; caller: Promise<Caller | null> }>();

  /** The user a session's access token is for, verified, or null. */
  async function sessionUser(token: string): Promise<string | null> {
    try {
      if (decodeProtectedHeader(token).alg !== "HS256") {
        const { payload } = await jwtVerify(token, keys, { issuer: options.issuer, audience: "authenticated" });
        return payload.role === "authenticated" && typeof payload.sub === "string" ? payload.sub : null;
      }
    } catch {
      return null;
    }
    // A project still on the shared secret publishes no key to check with: its auth server says.
    const response = await fetch(`${options.supabaseUrl}/auth/v1/user`, { headers: { apikey: options.publishableKey, authorization: `Bearer ${token}` } });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status >= 500) throw new Error(`auth answered ${response.status}`);
      return null;
    }
    const user = (await response.json()) as { id?: unknown };
    return typeof user.id === "string" ? user.id : null;
  }

  async function look(credential: string): Promise<Caller | null> {
    if (credential.startsWith("board_")) {
      if (!TOKEN.test(credential)) return null;
      // `last_used_at` moves at most once a minute, so a busy agent doesn't write on every request.
      const { rows } = await options.pool.query(
        `with used as (
           update board.app_tokens set last_used_at = now()
           where hash = $1 and (last_used_at is null or last_used_at < now() - interval '1 minute')
         )
         select m.user_id, m.email, m.handle, m.role from board.app_tokens t join board.app_members m using (user_id) where t.hash = $1`,
        [hashOf(credential)],
      );
      return rows[0] ? { member: memberOf(rows[0]), by: "token" } : null;
    }
    const userId = await sessionUser(credential);
    if (userId === null) return null;
    const { rows } = await options.pool.query("select user_id, email, handle, role from board.app_members where user_id = $1", [userId]);
    return rows[0] ? { member: memberOf(rows[0]), by: "session" } : null;
  }

  return (credential) => {
    const key = hashOf(credential);
    const now = Date.now();
    const known = kept.get(key);
    if (known && known.until > now) return known.caller;
    const caller = look(credential);
    if (kept.size >= 500) for (const [one, { until }] of kept) if (until <= now || kept.size >= 500) kept.delete(one);
    kept.set(key, { until: now + KEPT_MS, caller });
    caller.catch(() => kept.delete(key));
    return caller;
  };
}

export const memberOf = (row: Record<string, unknown>): Member => ({
  userId: String(row.user_id),
  email: String(row.email),
  handle: String(row.handle),
  role: row.role as Role,
});
