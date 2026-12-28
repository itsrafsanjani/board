// Adds, lists, and removes members with the project's secret key: how the first admin gets in.
//   pnpm member add ada@example.com --handle ada --role admin
//   pnpm member list
//   pnpm member remove ada@example.com
//   pnpm member password ada@example.com
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { handle: { type: "string" }, role: { type: "string" }, existing: { type: "boolean" } } });
const [command, email] = positionals;
const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
const key = process.env.SUPABASE_SECRET_KEY;

function fail(message: string): never {
  console.error(`member: ${message}`);
  process.exit(1);
}
if (!url || !key) fail("set SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local");

type Member = { userId: string; email: string; handle: string; role: string };
async function ask<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await fetch(`${url}/functions/v1/board/-/members${path}`, {
    method,
    headers: { "x-board-owner-key": key!, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let answer: T & { error?: { message?: string } };
  try {
    answer = JSON.parse(text);
  } catch {
    fail(`the function answered ${response.status}: ${text.slice(0, 300)}`);
  }
  if (!response.ok) fail(answer.error?.message ?? `the function answered ${response.status}`);
  return answer;
}

async function find(): Promise<Member> {
  if (!email) fail(`${command} whom? pass their email`);
  const { members } = await ask<{ members: Member[] }>("GET", "");
  return members.find((member) => member.email === email.toLowerCase()) ?? fail(`${email} isn't a member`);
}

if (command === "list") {
  for (const { handle, role, email } of (await ask<{ members: Member[] }>("GET", "")).members) console.log(`${handle}  ${role}  ${email}`);
} else if (command === "add") {
  if (!email || !values.handle) fail("add whom? pnpm member add ada@example.com --handle ada [--role admin|member|viewer]");
  const { member, password } = await ask<{ member: Member; password: string | null }>("POST", "", { email, handle: values.handle, role: values.role ?? "member", existing: values.existing ?? false });
  console.log(`${member.handle}  ${member.role}  ${member.email}`);
  if (password) console.log(`password  ${password}  (not shown again)`);
} else if (command === "remove") {
  const member = await find();
  await ask("DELETE", `/${member.userId}`);
  console.log(`${member.email}  removed`);
} else if (command === "password") {
  const member = await find();
  console.log(`password  ${(await ask<{ password: string }>("POST", `/${member.userId}/password`)).password}  (not shown again)`);
} else fail("add, list, remove, or password");
