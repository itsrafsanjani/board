import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { hashOf, memberOf, newToken, ROLES, type Caller, type Role } from "./auth.ts";

// The routes under `/-/`, which are this template's and not the board's: who's a member, and the
// tokens each one makes.

export type AdminOptions = { pool: Pool; supabaseUrl: string; secretKey: string };

const TOKENS_MAX = 50;
const HANDLE = /^[a-z][a-z0-9-]{0,31}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** The body as an object, at most 16 KB of it. */
async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > 16_384) throw new Refusal(413, "too_large", "that's more than this route takes");
  try {
    const body: unknown = JSON.parse(text || "{}");
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {}
  throw new Refusal(400, "invalid_body", "send a JSON object");
}

export function adminRoutes(options: AdminOptions) {
  const { pool } = options;
  const keyHeaders: Record<string, string> = {
    apikey: options.secretKey,
    "content-type": "application/json",
    ...(options.secretKey.startsWith("ey") ? { authorization: `Bearer ${options.secretKey}` } : {}),
  };

  async function auth(method: string, path: string, body: object): Promise<{ id: string; hashed_token?: string }> {
    const response = await fetch(`${options.supabaseUrl}/auth/v1/admin/${path}`, { method, headers: keyHeaders, body: JSON.stringify(body) });
    const said = (await response.json().catch(() => ({}))) as { id?: string; hashed_token?: string; msg?: string; message?: string };
    if (!response.ok || !said.id) throw new Refusal(502, "auth_failed", `Supabase Auth answered ${response.status}: ${said.msg ?? said.message ?? "no reason given"}`);
    return { ...said, id: said.id };
  }

  const newPassword = () => randomBytes(18).toString("base64url");

  /** Runs `write` unless it leaves the board with no admin. */
  async function keepingAnAdmin(write: string, values: unknown[]): Promise<boolean> {
    const client = await pool.connect();
    try {
      await client.query("begin");
      // One change at a time, so two admins can't each take out the other.
      await client.query("lock table board.app_members in share row exclusive mode");
      const { rowCount } = await client.query(write, values);
      const { rows } = await client.query("select count(*)::int as n from board.app_members where role = 'admin'");
      if (rows[0].n === 0) throw new Refusal(409, "last_admin", "that's the board's only admin: make someone else one first");
      await client.query("commit");
      return (rowCount ?? 0) > 0;
    } catch (error) {
      await client.query("rollback").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function addMember(request: Request): Promise<Response> {
    const body = await bodyOf(request);
    const email = String(body.email ?? "").trim().toLowerCase();
    const handle = String(body.handle ?? "").trim().toLowerCase();
    const role = (body.role ?? "member") as Role;
    if (!EMAIL.test(email)) throw new Refusal(400, "invalid_email", "that isn't an email address");
    if (!HANDLE.test(handle)) throw new Refusal(400, "invalid_handle", "a handle is a letter, then up to 31 lowercase letters, numbers, and hyphens");
    if (!ROLES.includes(role)) throw new Refusal(400, "invalid_role", `a role is ${ROLES.join(", ")}`);
    const taken = await pool.query("select email, handle from board.app_members where lower(email) = $1 or handle = $2", [email, handle]);
    if (taken.rows.length > 0) throw new Refusal(409, "taken", taken.rows.some((row) => row.handle === handle) ? `the handle ${handle} is taken` : `${email} is already a member`);

    const found = await pool.query("select id from auth.users where lower(email) = $1", [email]);
    let userId: string = found.rows[0]?.id;
    let password: string | null = null;
    if (userId === undefined) {
      password = newPassword();
      userId = (await auth("POST", "users", { email, password, email_confirm: true })).id;
    } else if (body.existing !== true) {
      // Whoever made it chose its password, and may not be who the email says: an admin has to mean it.
      throw new Refusal(409, "account_exists", `${email} already has an account in this project, made outside the board: add it as it is with existing, or delete the account first`);
    }
    const { rows } = await pool.query("insert into board.app_members (user_id, email, handle, role) values ($1, $2, $3, $4) returning *", [userId, email, handle, role]);
    return json(201, { member: memberOf(rows[0]), password });
  }

  async function members(request: Request, id: string | undefined, action: string | undefined): Promise<Response> {
    if (id === undefined) {
      if (request.method === "GET") {
        const { rows } = await pool.query("select * from board.app_members order by added_at, handle");
        return json(200, { members: rows.map(memberOf) });
      }
      if (request.method === "POST") return addMember(request);
    } else if (UUID.test(id)) {
      const missing = new Refusal(404, "no_member", "no member with that ID");
      if (action === "password" && request.method === "POST") {
        const { rows } = await pool.query("select 1 from board.app_members where user_id = $1", [id]);
        if (rows.length === 0) throw missing;
        const password = newPassword();
        await auth("PUT", `users/${id}`, { password });
        return json(200, { password });
      }
      if (action === "reset" && request.method === "POST") {
        const { rows } = await pool.query("select u.email from board.app_members m join auth.users u on u.id = m.user_id where m.user_id = $1", [id]);
        if (rows.length === 0) throw missing;
        // Supabase makes the token and sends nothing. The page trades it for a session, once.
        const { hashed_token: token } = await auth("POST", "generate_link", { type: "recovery", email: rows[0].email });
        if (!token) throw new Refusal(502, "auth_failed", "Supabase Auth made no reset token");
        return json(200, { token });
      }
      if (action === undefined && request.method === "PATCH") {
        const { role } = await bodyOf(request);
        if (!ROLES.includes(role as Role)) throw new Refusal(400, "invalid_role", `a role is ${ROLES.join(", ")}`);
        if (!(await keepingAnAdmin("update board.app_members set role = $2 where user_id = $1", [id, role]))) throw missing;
        return json(200, { ok: true });
      }
      if (action === undefined && request.method === "DELETE") {
        // Their tokens go with them. Their account in the project stays, and what they wrote stays theirs.
        if (!(await keepingAnAdmin("delete from board.app_members where user_id = $1", [id]))) throw missing;
        return json(200, { ok: true });
      }
    }
    throw new Refusal(404, "not_found", "no such route");
  }

  async function tokens(request: Request, caller: Caller, id: string | undefined): Promise<Response> {
    // A token can't make another, so one that leaks is over once it's deleted.
    if (caller.by !== "session") throw new Refusal(403, "session_required", "sign in to manage tokens: a token can't");
    const { userId } = caller.member;
    if (id === undefined && request.method === "GET") {
      const { rows } = await pool.query("select id, name, created_at, last_used_at from board.app_tokens where user_id = $1 order by created_at", [userId]);
      return json(200, { tokens: rows.map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at, lastUsedAt: row.last_used_at })) });
    }
    if (id === undefined && request.method === "POST") {
      const name = String((await bodyOf(request)).name ?? "").trim();
      if (name.length < 1 || name.length > 64) throw new Refusal(400, "invalid_name", "name the token, in at most 64 characters");
      const token = newToken();
      const { rows } = await pool.query(
        `insert into board.app_tokens (user_id, name, hash)
         select $1, $2, $3 where (select count(*) from board.app_tokens where user_id = $1) < ${TOKENS_MAX} returning id`,
        [userId, name, hashOf(token)],
      );
      if (rows.length === 0) throw new Refusal(409, "too_many", `you have ${TOKENS_MAX} tokens: delete one first`);
      return json(201, { id: rows[0].id, name, token });
    }
    if (id !== undefined && UUID.test(id) && request.method === "DELETE") {
      const { rowCount } = await pool.query("delete from board.app_tokens where id = $1 and user_id = $2", [id, userId]);
      if (!rowCount) throw new Refusal(404, "no_token", "no token of yours with that ID");
      return json(200, { ok: true });
    }
    throw new Refusal(404, "not_found", "no such route");
  }

  /** `caller`: the member asking, or `"owner"` for whoever holds the project's secret key, or null. */
  return async (request: Request, path: string, caller: Caller | "owner" | null): Promise<Response> => {
    try {
      const [what, id, action] = path.split("/").filter(Boolean);
      if (caller === null) throw new Refusal(401, "unauthorized", "sign in as a member of this board");
      if (what === "members") {
        const admin = caller === "owner" || (caller.by === "session" && caller.member.role === "admin");
        if (!admin) throw new Refusal(403, "admin_required", "only an admin who's signed in manages members");
        return await members(request, id, action);
      }
      if (caller === "owner") throw new Refusal(403, "member_required", "the project's key isn't a member");
      if (what === "me" && request.method === "GET") return json(200, caller);
      if (what === "tokens") return await tokens(request, caller, id);
      throw new Refusal(404, "not_found", "no such route");
    } catch (error) {
      if (error instanceof Refusal) return json(error.status, { error: { code: error.code, message: error.message } });
      // Two people adding the same handle at once: the table's own rule says so.
      if ((error as { code?: string }).code === "23505") return json(409, { error: { code: "taken", message: "someone just took that handle or email" } });
      console.error("[board]", error);
      return json(500, { error: { code: "internal", message: "something went wrong: see the function's logs" } });
    }
  };
}
