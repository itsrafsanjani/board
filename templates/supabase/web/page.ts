// The page: signs a member in, then runs the board's own inspector (`app.js`, as @vercel/board ships
// it) against the function. The inspector talks to a proxy beside its page, `<base>/board/*`; here
// there's no server, so those requests go to the function instead, with the member's session.
import { AuthClient } from "@supabase/auth-js";
import type { Member } from "../office/office.ts";
import { account } from "./account.ts";
import { door, el, field } from "./dom.ts";
import { inPanel, passOn } from "./panel.ts";

const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? "";
const base = meta("inspect-base");
/** The board's own page is under here, whole. */
const classic = `${base}/classic`;
const isClassic = location.pathname === classic || location.pathname.startsWith(`${classic}/`);
const supabaseUrl = meta("board-supabase-url");
const key = meta("board-supabase-key");
const boardUrl = `${supabaseUrl}/functions/v1/board`;
const send = window.fetch.bind(window);

const auth = new AuthClient({
  url: `${supabaseUrl}/auth/v1`,
  headers: { apikey: key },
  storageKey: "board-session",
  persistSession: true,
  autoRefreshToken: true,
  detectSessionInUrl: false,
});

/** The session's access token, refreshed when it's about to run out, or null when signed out. */
async function token(): Promise<string | null> {
  return (await auth.getSession()).data.session?.access_token ?? null;
}

async function toBoard(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.delete("x-inspect-token");
  const bearer = await token();
  if (bearer) headers.set("authorization", `Bearer ${bearer}`);
  return send(boardUrl + path, { ...init, headers });
}

async function signIn(): Promise<void> {
  const said = el("p", { class: "said", role: "alert" });
  const button = el("button", { type: "submit" }, "Sign in");
  const form = el("form", {}, field("Email", { name: "email", type: "email", autocomplete: "username", required: "" }), field("Password", { name: "password", type: "password", autocomplete: "current-password", required: "" }), button, said);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    said.textContent = "";
    const data = new FormData(form);
    const { error } = await auth.signInWithPassword({ email: String(data.get("email")), password: String(data.get("password")) });
    if (!error) return void start();
    said.textContent = error.message;
    button.disabled = false;
  });
  door(document.title, form);
  document.querySelector(".door")!.classList.add("welcome");
}

/** Sets a password with a link an admin made. The link is used on submit, so opening it, as a chat's preview does, uses nothing. */
function resetPassword(tokenHash: string): void {
  const said = el("p", { class: "said", role: "alert" });
  const button = el("button", { type: "submit" }, "Set password");
  const form = el("form", {}, field("New password", { name: "password", type: "password", autocomplete: "new-password", minlength: "12", required: "" }), button, said);
  let used = false;
  const attempt = async (password: string): Promise<string | null> => {
    if (!used) {
      const { error } = await auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (error) return error.code === "otp_expired" ? "This link was used, or it ran out. Ask an admin for a new one." : error.message;
      used = true;
      history.replaceState(null, "", `${base}/`);
    }
    const { error } = await auth.updateUser({ password });
    if (error) return error.message;
    // Whoever knew the old password is signed out.
    await auth.signOut({ scope: "others" });
    return null;
  };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    said.textContent = "";
    const failure = await attempt(String(new FormData(form).get("password")));
    if (failure === null) return void start();
    said.textContent = failure;
    button.disabled = false;
  });
  door("Set your password", el("p", {}, "At least 12 characters."), form);
}

function runInspector(): void {
  const under = isClassic ? classic : base;
  document.querySelector<HTMLMetaElement>('meta[name="inspect-base"]')!.content = under;
  const proxy = `${location.origin}${under}/board`;
  window.fetch = (input, init) => {
    const href = input instanceof Request ? input.url : String(input);
    const rest = href.slice(proxy.length);
    if (typeof input !== "object" || input instanceof URL) if (href.startsWith(proxy) && (rest === "" || /^[/?]/.test(rest))) return inPanel ? passOn(rest, toBoard(rest, init)) : toBoard(rest, init);
    return send(input, init);
  };
  if (!inPanel) document.body.append(el("a", { class: "account-link", href: `${base}/account` }, "Account"));
  document.body.append(el("script", { type: "module", src: `${base}/app.js` }));
}

async function start(): Promise<void> {
  // Before the session: the link may be for someone else than who's signed in here.
  const reset = /^#reset=([\w-]+)$/.exec(location.hash)?.[1];
  if (reset) return resetPassword(reset);
  if ((await token()) === null) return signIn();
  let me: Response;
  try {
    me = await toBoard("/-/me");
  } catch {
    const again = el("button", {}, "Try again");
    again.addEventListener("click", () => void start());
    return door("Couldn't reach the board", el("p", {}, "It may be paused, or you may be offline."), again);
  }
  if (me.status === 401) {
    const out = el("button", {}, "Sign out");
    out.addEventListener("click", () => void auth.signOut({ scope: "local" }).then(start));
    return door("You're not a member of this board", el("p", {}, "Ask one of its admins to add you, then sign in again."), out);
  }
  if (!me.ok) return door("The board isn't working", el("p", {}, `It answered ${me.status}. Its function's logs say why.`));
  const { member } = (await me.json()) as { member: { userId: string; email: string; handle: string; role: string } };
  if (location.pathname.replace(/\/+$/, "") === `${base}/account`) return account({ auth, member, boardUrl, base, call: toBoard });
  document.getElementById("root")!.replaceChildren();
  if (isClassic) return runInspector();
  // A new version takes the old one's files with it: a page from just before loads again, once.
  const office = await import("../office/main.tsx").catch(() => null);
  if (!office) {
    if (sessionStorage.getItem("office.again") === null) return sessionStorage.setItem("office.again", "1"), location.reload();
    sessionStorage.removeItem("office.again");
    const again = el("button", {}, "Try again");
    again.addEventListener("click", () => location.reload());
    return door("The office didn't load", el("p", {}, "It may be updating. Give it a minute."), again, el("a", { href: classic }, "Open the board on its own"));
  }
  sessionStorage.removeItem("office.again");
  office.openOffice({ member: member as Member, base, boardUrl, token, call: toBoard, signOut: async () => void (await auth.signOut({ scope: "local" })) });
}

// A link opened in a tab that's on the page already changes only the hash.
window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#reset=")) location.reload();
});
void start();
