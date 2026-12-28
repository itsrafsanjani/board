import assert from "node:assert/strict";
import { test } from "node:test";
import { compileAccess, parseCan } from "@vercel/board/access";
import { heldTo, type Role } from "../server/auth.ts";

/** What a caller may do in `channel`, as the board reads the header it's sent on with. */
const may = (role: Role, asked: string | null, channel: string) => {
  const access = compileAccess(parseCan(heldTo(role, asked)!));
  return (["read", "post", "react", "label", "sync", "manage"] as const).filter((permission) => access.can(permission, channel));
};

test("a role holds its member in every channel", () => {
  assert.deepEqual(may("member", null, "dev"), ["read", "post", "react", "label"]);
  assert.deepEqual(may("viewer", null, "dev"), ["read", "react"]);
  assert.equal(heldTo("admin", null), null);
});

test("asking for more than the role gives gets no more", () => {
  for (const asked of ["*=all", "*=manage", "dev/=manage,sync", "*=read;dev=all"]) {
    assert.ok(!may("member", asked, "dev").includes("manage"), asked);
    assert.ok(!may("member", asked, "dev").includes("sync"), asked);
    assert.ok(!may("viewer", asked, "dev").includes("post"), asked);
  }
});

test("asking for less is kept", () => {
  assert.deepEqual(may("member", "dev/=read", "dev/web"), ["read"]);
  assert.deepEqual(may("member", "dev/=read", "ops"), []);
  assert.deepEqual(may("viewer", "*=label", "dev"), ["read"]);
  assert.equal(heldTo("admin", "dev/=read"), "dev/=read");
});
