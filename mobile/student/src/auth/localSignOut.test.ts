import assert from "node:assert/strict";
import { test } from "node:test";

import { localSignOut, serialMutations, sessionKey, type LocalSignOutDeps } from "./localSignOut.ts";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const stored = (sessionId: string, refresh = `r-${sessionId}`) =>
  JSON.stringify({ access_token: `${b64({ alg: "none" })}.${b64({ session_id: sessionId, sub: "u" })}.sig`, refresh_token: refresh });

/** A fake SDK store with a lock that records whether reads and removals ran inside it. */
function harness(initial: string | null, signOut: LocalSignOutDeps["signOut"]) {
  const state = { value: initial, locked: false, outsideLock: [] as string[], removed: 0 };
  let tail: Promise<unknown> = Promise.resolve();
  const deps: LocalSignOutDeps = {
    signOut,
    withLock: (work) => {
      const run = tail.then(async () => {
        state.locked = true;
        try {
          return await work();
        } finally {
          state.locked = false;
        }
      });
      tail = run.catch(() => {});
      return run;
    },
    read: async () => {
      if (!state.locked) state.outsideLock.push("read");
      return state.value;
    },
    remove: async () => {
      if (!state.locked) state.outsideLock.push("remove");
      state.removed += 1;
      state.value = null;
    },
  };
  return { deps, state };
}

test("a successful SDK sign-out is trusted and nothing else is removed", async () => {
  const { deps, state } = harness(stored("s1"), async () => {
    state.value = null;
    return { error: null };
  });
  assert.equal(await localSignOut(deps), true);
  assert.equal(state.removed, 0);
  assert.deepEqual(state.outsideLock, []);
});

test("a returned error removes the same session under the lock", async () => {
  const { deps, state } = harness(stored("s1"), async () => ({ error: new Error("load failed") }));
  assert.equal(await localSignOut(deps), true);
  assert.equal(state.value, null);
  assert.equal(state.removed, 1);
  assert.deepEqual(state.outsideLock, []);
});

test("a thrown sign-out removes a refreshed token of the same session", async () => {
  const { deps, state } = harness(stored("s1", "r-old"), async () => {
    state.value = stored("s1", "r-rotated"); // a refresh rotated the token; same login session
    throw new Error("lock timeout");
  });
  assert.equal(await localSignOut(deps), true);
  assert.equal(state.value, null);
});

test("a session stored by a newer sign-in is never deleted", async () => {
  const newer = stored("s2");
  for (const outcome of ["error", "throw"] as const) {
    const { deps, state } = harness(stored("s1"), async () => {
      state.value = newer;
      if (outcome === "throw") throw new Error("storage");
      return { error: new Error("storage") };
    });
    assert.equal(await localSignOut(deps), true, outcome);
    assert.equal(state.value, newer, outcome);
    assert.equal(state.removed, 0, outcome);
  }
});

test("a sign-in queued behind a sign-out, even for the same user, is never removed", async () => {
  const mutate = serialMutations();
  const replacement = stored("s2"); // same user, new login session
  let signIn: Promise<void> | null = null;
  const { deps, state } = harness(stored("s1"), async () => {
    state.value = null; // the SDK removes whatever is stored when it runs
    return { error: null };
  });
  const read = deps.read;
  deps.read = async () => {
    // A sign-in requested right after the snapshot, before the SDK's sign-out takes its lock.
    signIn ??= mutate(async () => void (state.value = replacement));
    return read();
  };
  assert.equal(await mutate(() => localSignOut(deps)), true);
  await signIn;
  assert.equal(state.value, replacement);
});

test("a failed mutation does not block the next", async () => {
  const mutate = serialMutations();
  await assert.rejects(mutate(async () => Promise.reject(new Error("x"))));
  assert.equal(await mutate(async () => 1), 1);
});

test("an unreadable session is never guessed at; nothing stored is already signed out", async () => {
  const unreadable = harness(stored("s1"), async () => ({ error: new Error("x") }));
  unreadable.deps.read = async () => Promise.reject(new Error("keychain locked"));
  assert.equal(await localSignOut(unreadable.deps), false);
  assert.equal(unreadable.state.removed, 0);

  const empty = harness(null, async () => ({ error: new Error("x") }));
  assert.equal(await localSignOut(empty.deps), true);
  assert.equal(empty.state.removed, 0);

  const failing = harness(stored("s1"), async () => ({ error: new Error("x") }));
  failing.deps.remove = async () => Promise.reject(new Error("storage"));
  assert.equal(await localSignOut(failing.deps), false);
});

test("session keys follow the login session, falling back to the refresh token", () => {
  assert.equal(sessionKey(stored("abc", "r1")), "session:abc");
  assert.equal(sessionKey(stored("abc", "r2")), "session:abc");
  assert.equal(sessionKey(JSON.stringify({ access_token: "not-a-jwt", refresh_token: "r9" })), "refresh:r9");
  assert.equal(sessionKey("{"), null);
  assert.equal(sessionKey(null), null);
  assert.equal(sessionKey(JSON.stringify({})), null);
});
