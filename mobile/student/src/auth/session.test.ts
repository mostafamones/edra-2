import assert from "node:assert/strict";
import { test } from "node:test";

import { AuthFailure, type AuthAuthority, type SessionIdentity } from "./authority.ts";
import { SessionController } from "./session.ts";

function fakeAuthority(restore: () => Promise<SessionIdentity>) {
  let listener: ((identity: SessionIdentity | null) => void) | null = null;
  const log: string[] = [];
  const authority: AuthAuthority = {
    restoreSession: () => {
      log.push("restore");
      return restore();
    },
    accessToken: async () => "t",
    signOut: async () => void log.push("signOut"),
    onIdentityChange: (l) => {
      listener = l;
      return () => (listener = null);
    },
  };
  return { authority, log, emit: (identity: SessionIdentity | null) => listener?.(identity) };
}

test("without configuration the session stays unconfigured", async () => {
  const session = new SessionController(null);
  await session.restore();
  assert.equal(session.state, "unconfigured");
  await session.signOut();
  assert.equal(session.state, "unconfigured");
});

test("restore authenticates and creates an account scope", async () => {
  const { authority } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  assert.equal(session.state, "restoring");
  await Promise.all([session.restore(), session.restore()]);
  assert.equal(session.state, "authenticated");
  assert.equal(session.userId, "u1");
  assert.equal(session.scope?.isActive, true);
});

test("concurrent restores share one attempt", async () => {
  const { authority, log } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await Promise.all([session.restore(), session.restore()]);
  assert.deepEqual(log, ["restore"]);
});

test("a rejected session signs out and clears credentials", async () => {
  const { authority, log } = fakeAuthority(async () => Promise.reject(new AuthFailure("signedOut")));
  const session = new SessionController(authority);
  await session.restore();
  assert.equal(session.state, "signedOut");
  assert.deepEqual(log, ["restore", "signOut"]);
});

test("an unreachable auth service keeps credentials and offers retry", async () => {
  let fail = true;
  const { authority, log } = fakeAuthority(async () =>
    fail ? Promise.reject(new AuthFailure("unavailable")) : { userId: "u1" },
  );
  const session = new SessionController(authority);
  await session.restore();
  assert.equal(session.state, "restoreFailed");
  assert.ok(!log.includes("signOut"));
  fail = false;
  await session.retryRestore();
  assert.equal(session.state, "authenticated");
});

test("sign-out ends the scope before clearing credentials and runs account cleanup", async () => {
  const { authority, log } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const scope = session.scope!;
  const cleaned: string[] = [];
  session.onAccountEnd((ended) => {
    assert.equal(ended.isActive, false);
    cleaned.push(ended.userId);
  });
  await session.signOut();
  assert.equal(scope.isActive, false);
  assert.equal(session.state, "signedOut");
  assert.equal(session.scope, null);
  assert.deepEqual(cleaned, ["u1"]);
  assert.equal(log.at(-1), "signOut");
});

test("a late 401 from an ended scope does not sign out the current account", async () => {
  const { authority, emit, log } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const first = session.scope!;
  emit({ userId: "u2" });
  assert.equal(first.isActive, false);
  assert.equal(session.userId, "u2");
  await session.signOutFrom(first);
  assert.equal(session.state, "authenticated");
  assert.ok(!log.includes("signOut"));
  await session.signOutFrom(session.scope!);
  assert.equal(session.state, "signedOut");
});

test("a sign-out observed by the authority ends the account", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const scope = session.scope!;
  const cleaned: string[] = [];
  session.onAccountEnd((s) => void cleaned.push(s.userId));
  emit(null);
  assert.equal(session.state, "signedOut");
  assert.equal(scope.isActive, false);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(cleaned, ["u1"]);
});

test("token refreshes for the same user keep the scope", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const scope = session.scope!;
  emit({ userId: "u1" });
  assert.equal(session.scope, scope);
  assert.equal(scope.isActive, true);
});

test("a restore that finishes after sign-out cannot authenticate", async () => {
  let resolve!: (identity: SessionIdentity) => void;
  const { authority } = fakeAuthority(() => new Promise((r) => (resolve = r)));
  const session = new SessionController(authority);
  const restoring = session.restore();
  await session.signOut();
  resolve({ userId: "u1" });
  await restoring;
  assert.equal(session.state, "signedOut");
  assert.equal(session.scope, null);
});

test("identity events during restore are left to the restore result", async () => {
  let resolve!: (identity: SessionIdentity) => void;
  const { authority, emit } = fakeAuthority(() => new Promise((r) => (resolve = r)));
  const session = new SessionController(authority);
  const restoring = session.restore();
  emit({ userId: "u9" });
  assert.equal(session.state, "restoring");
  resolve({ userId: "u1" });
  await restoring;
  assert.equal(session.userId, "u1");
});
