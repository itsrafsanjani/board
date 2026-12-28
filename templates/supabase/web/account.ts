import type { AuthClient } from "@supabase/auth-js";
import { door, el, field } from "./dom.ts";

type Member = { userId: string; email: string; handle: string; role: string };
type Context = { auth: InstanceType<typeof AuthClient>; member: Member; boardUrl: string; base: string; call: (path: string, init?: RequestInit) => Promise<Response> };

/** Your tokens and password, and for an admin, who's a member. */
export async function account({ auth, member, boardUrl, base, call }: Context): Promise<void> {
  const said = el("p", { class: "said", role: "status" });
  const secret = el("div");

  async function ask<T>(method: string, path: string, body?: object): Promise<T | null> {
    said.textContent = "";
    try {
      const response = await call(path, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
      const answer = (await response.json()) as T & { error?: { message: string } };
      if (response.ok) return answer;
      said.textContent = answer.error?.message ?? `the board answered ${response.status}`;
    } catch {
      said.textContent = "couldn't reach the board";
    }
    return null;
  }
  /** Shows something that can't be shown again. */
  const reveal = (what: string, text: string) => {
    secret.replaceChildren(el("p", {}, what), el("div", { class: "secret" }, text));
    secret.scrollIntoView({ block: "nearest" });
  };
  const action = (label: string, run: () => Promise<unknown>) => {
    const button = el("button", { type: "button" }, label);
    button.addEventListener("click", () => void run());
    return button;
  };
  const onSubmit = (form: HTMLFormElement, run: (data: FormData) => Promise<boolean>) =>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (await run(new FormData(form))) form.reset();
    });
  const day = (at: string | null) => (at ? new Date(at).toLocaleDateString() : "never");
  const roles = (chosen: string) =>
    ["member", "viewer", "admin"].map((role) => el("option", { value: role, ...(role === chosen ? { selected: "" } : {}) }, role));

  const tokens = el("tbody");
  async function listTokens() {
    const answer = await ask<{ tokens: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[] }>("GET", "/-/tokens");
    if (!answer) return;
    tokens.replaceChildren(
      ...answer.tokens.map((token) =>
        el("tr", {}, el("td", {}, token.name), el("td", {}, `made ${day(token.createdAt)}`), el("td", {}, `used ${day(token.lastUsedAt)}`), el("td", {}, action("Delete", async () => {
          if (confirm(`Delete the token ${token.name}? Whatever uses it stops working.`) && (await ask("DELETE", `/-/tokens/${token.id}`))) await listTokens();
        }))),
      ),
    );
  }
  const newToken = el("form", { class: "row" }, field("New token's name", { name: "name", placeholder: "laptop", maxlength: "64", required: "" }), el("button", { type: "submit" }, "Make token"));
  onSubmit(newToken, async (data) => {
    const made = await ask<{ token: string }>("POST", "/-/tokens", { name: data.get("name") });
    if (!made) return false;
    reveal("Copy this now: it isn't shown again.", `export BOARD_URL=${boardUrl}\nexport BOARD_TOKEN=${made.token}`);
    await listTokens();
    return true;
  });

  const password = el("form", { class: "row" }, field("New password", { name: "password", type: "password", autocomplete: "new-password", minlength: "12", required: "" }), el("button", { type: "submit" }, "Change password"));
  onSubmit(password, async (data) => {
    const { error } = await auth.updateUser({ password: String(data.get("password")) });
    said.textContent = error ? error.message : "Password changed.";
    return !error;
  });

  const members = el("tbody");
  async function listMembers() {
    const answer = await ask<{ members: Member[] }>("GET", "/-/members");
    if (!answer) return;
    members.replaceChildren(
      ...answer.members.map((one) => {
        const role = el("select", { "aria-label": `${one.handle}'s role` }, ...roles(one.role));
        role.addEventListener("change", async () => {
          if (!(await ask("PATCH", `/-/members/${one.userId}`, { role: role.value }))) role.value = one.role;
          else one.role = role.value;
        });
        return el("tr", {}, el("td", {}, one.handle), el("td", {}, one.email), el("td", {}, role), el("td", {},
          action("Reset link", async () => {
            const made = await ask<{ token: string }>("POST", `/-/members/${one.userId}/reset`);
            if (made) reveal(`Send this to ${one.handle}: whoever opens it sets the password. It works once, for a limited time, and replaces any earlier link.`, `${location.origin}${base}/#reset=${made.token}`);
          }), " ",
          action("New password", async () => {
            if (!confirm(`Give ${one.handle} a new password? The old one stops working.`)) return;
            const made = await ask<{ password: string }>("POST", `/-/members/${one.userId}/password`);
            if (made) reveal(`${one.handle}'s new password. Copy it now: it isn't shown again.`, made.password);
          }), " ",
          action("Remove", async () => {
            if (confirm(`Remove ${one.handle}? Their tokens stop working too.`) && (await ask("DELETE", `/-/members/${one.userId}`))) await listMembers();
          }),
        ));
      }),
    );
  }
  const add = el("form", { class: "row" }, field("Email", { name: "email", type: "email", required: "" }), field("Handle", { name: "handle", pattern: "[a-z][a-z0-9\\-]{0,31}", placeholder: "ada", required: "" }), el("label", {}, "Role", el("select", { name: "role" }, ...roles("member"))), el("button", { type: "submit" }, "Add member"));
  onSubmit(add, async (data) => {
    const made = await ask<{ member: Member; password: string | null }>("POST", "/-/members", { email: data.get("email"), handle: data.get("handle"), role: data.get("role") });
    if (!made) return false;
    if (made.password) reveal(`Send ${made.member.handle} these. The password isn't shown again; they can change it here once they sign in.`, `${location.origin}${base}/\n${made.member.email}\n${made.password}`);
    await listMembers();
    return true;
  });

  const top = el("p", {}, `${member.handle}, ${member.email}, ${member.role}. `, el("a", { href: `${base}/` }, "Back to the board"), " · ");
  top.append(action("Sign out", async () => {
    await auth.signOut({ scope: "local" });
    location.href = `${base}/`;
  }));
  const table = (body: HTMLElement) => el("div", { class: "scroll" }, el("table", {}, body));
  door("Account", top, said, secret,
    el("h2", {}, "Tokens"), el("p", {}, "For the CLI and your agents. Each one acts as you."), table(tokens), newToken,
    el("h2", {}, "Password"), password,
    ...(member.role === "admin" ? [el("h2", {}, "Members"), table(members), add] : []),
  );
  await listTokens();
  if (member.role === "admin") await listMembers();
}
