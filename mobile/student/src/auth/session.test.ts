import assert from "node:assert/strict";
import { test } from "node:test";

import { AuthFailure, SignInFailure, type AuthAuthority, type SessionIdentity } from "./authority.ts";
import { rootContent } from "../features/auth/rootContent.ts";
import { SessionController } from "./session.ts";

function fakeAuthority(restore: () => Promise<SessionIdentity>) {
  let listener: ((identity: SessionIdentity | null) => void) | null = null;
  const log: string[] = [];
  const authority: AuthAuthority = {
    restoreSession: () => {
      log.push("restore");
      return restore();
    },
    signIn: async (phone) => {
      log.push(`signIn:${phone}`);
      return { userId: "u1" };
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

const settle = () => new Promise((r) => setTimeout(r, 5));

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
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
  await settle();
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
  assert.equal(session.state, "ending");
  assert.equal(scope.isActive, false);
  await settle();
  assert.equal(session.state, "signedOut");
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

test("the next account is exposed only after the previous account's cleanup finishes", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const first = session.scope!;
  const gate = deferred();
  const seen: string[] = [];
  session.onAccountEnd(async (ended) => {
    seen.push(`start:${ended.userId}:${session.state}:${session.userId}`);
    await gate.promise;
    seen.push(`end:${ended.userId}`);
  });
  session.subscribe(() => seen.push(`state:${session.state}:${session.userId}`));
  emit({ userId: "u2" });
  assert.equal(first.isActive, false);
  await settle();
  assert.equal(session.state, "ending");
  assert.equal(session.scope, null);
  gate.resolve();
  await settle();
  assert.equal(session.userId, "u2");
  assert.deepEqual(seen, ["state:ending:null", "start:u1:ending:null", "end:u1", "state:authenticated:u2"]);
});

test("sign-out clears credentials and runs cleanups before exposing signed out", async () => {
  const { authority, log } = fakeAuthority(async () => ({ userId: "u1" }));
  const credentials = deferred();
  authority.signOut = async () => {
    log.push("signOut:start");
    await credentials.promise;
    log.push("signOut:end");
  };
  const session = new SessionController(authority);
  await session.restore();
  session.onAccountEnd(() => void log.push(`cleanup:${session.state}`));
  const signingOut = session.signOut();
  assert.equal(session.state, "ending");
  await settle();
  assert.equal(session.state, "ending");
  credentials.resolve();
  await signingOut;
  assert.equal(session.state, "signedOut");
  assert.deepEqual(log.slice(1), ["signOut:start", "signOut:end", "cleanup:ending"]);
});

test("rapid account changes run in order and expose only the newest account", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const exposed: (string | null)[] = [];
  const cleaned: string[] = [];
  session.subscribe(() => {
    if (session.state !== "ending") exposed.push(session.userId);
  });
  session.onAccountEnd(async (ended) => {
    await settle();
    cleaned.push(ended.userId);
  });
  emit({ userId: "u2" });
  emit(null);
  emit({ userId: "u3" });
  await settle();
  await settle();
  assert.equal(session.userId, "u3");
  assert.deepEqual(exposed, ["u3"]);
  assert.deepEqual(cleaned, ["u1"]);
});

test("an observed sign-out during a user sign-out is the same transition", async () => {
  const { authority, emit, log } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  let cleanups = 0;
  session.onAccountEnd(() => void (cleanups += 1));
  const first = session.signOut();
  emit(null);
  const second = session.signOut();
  await Promise.all([first, second]);
  assert.equal(session.state, "signedOut");
  assert.equal(log.filter((entry) => entry === "signOut").length, 1);
  assert.equal(cleanups, 1);
});

test("a cleanup that requests a sign-out does not deadlock", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  let requested = false;
  session.onAccountEnd(async (_scope, requests) => {
    requests.signOut();
    requested = true;
  });
  emit({ userId: "u2" });
  await settle();
  await settle();
  assert.ok(requested);
  assert.equal(session.state, "signedOut", "the newer sign-out supersedes the account change");
  assert.equal(session.scope, null);
});

test("an external sign-out during an async cleanup resolves only once signed out is exposed", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const gate = deferred();
  const started = deferred();
  session.onAccountEnd(async () => {
    started.resolve();
    await gate.promise;
  });
  emit({ userId: "u2" });
  await started.promise;
  let resolved = false;
  const signingOut = session.signOut().then(() => (resolved = true));
  await settle();
  assert.equal(resolved, false, "the cleanup is still running");
  gate.resolve();
  await signingOut;
  assert.equal(session.state, "signedOut");
});

test("a stale identity of the signed-out account cannot bring it back", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const signOut = deferred();
  authority.signOut = () => signOut.promise;
  const session = new SessionController(authority);
  await session.restore();
  const signingOut = session.signOut();
  emit({ userId: "u1" }); // a refresh event queued before the credentials were cleared
  assert.equal(session.state, "ending");
  signOut.resolve();
  await signingOut;
  emit({ userId: "u1" }); // delivered after the sign-out was exposed
  await settle();
  assert.equal(session.state, "signedOut");
  assert.equal(session.scope, null);
});

test("a rejected restore clears credentials through the same transition", async () => {
  const { authority, log } = fakeAuthority(async () => Promise.reject(new AuthFailure("signedOut")));
  const session = new SessionController(authority);
  const states: string[] = [];
  session.subscribe(() => states.push(session.state));
  await session.restore();
  assert.deepEqual(states, ["ending", "signedOut"]);
  assert.deepEqual(log, ["restore", "signOut"]);
});

test("dispose discards a transition that is still clearing the previous account", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  const gate = deferred();
  session.onAccountEnd(() => gate.promise);
  emit({ userId: "u2" });
  session.dispose();
  gate.resolve();
  await settle();
  assert.equal(session.scope, null);
  emit({ userId: "u3" });
  await settle();
  assert.equal(session.scope, null);
});

for (const source of ["ending subscriber", "abort listener"]) {
  test(`sign-out from an ${source} waits for the account being replaced`, async () => {
    const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
    const session = new SessionController(authority);
    await session.restore();
    const gate = deferred();
    let cleanups = 0;
    session.onAccountEnd(() => {
      cleanups += 1;
      return gate.promise;
    });
    let signingOut: Promise<void> | undefined;
    let resolved = false;
    const request = () => {
      signingOut = session.signOut().then(() => { resolved = true; });
    };
    if (source === "ending subscriber") {
      session.subscribe(() => { if (session.state === "ending") request(); });
    } else {
      session.scope!.signal.addEventListener("abort", request, { once: true });
    }
    emit({ userId: "u2" });
    assert.ok(signingOut);
    await settle();
    assert.equal(resolved, false);
    assert.equal(session.state, "ending");
    gate.resolve();
    await signingOut;
    assert.equal(cleanups, 1);
    assert.equal(session.state, "signedOut");
  });
}

const signedOutSession = async () => {
  const fake = fakeAuthority(async () => Promise.reject(new AuthFailure("signedOut")));
  const session = new SessionController(fake.authority);
  await session.restore();
  assert.equal(session.state, "signedOut");
  fake.log.length = 0;
  return { ...fake, session };
};

test("sign-in authenticates the account the authority signed in", async () => {
  const { authority, log, session } = await signedOutSession();
  authority.signIn = async (phone) => {
    log.push(`signIn:${phone}`);
    return { userId: "u7" };
  };
  const result = await session.signIn("+201001234567", "secret");
  assert.deepEqual(result, { ok: true });
  assert.equal(session.state, "authenticated");
  assert.equal(session.userId, "u7");
  assert.equal(session.signingIn, false);
  assert.deepEqual(log, ["signIn:+201001234567"]);
});

test("sign-in after a user sign-out establishes the account despite the stale-identity fence", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  await session.signOut();
  emit({ userId: "u1" }); // stale: still ignored before an explicit sign-in
  await settle();
  assert.equal(session.state, "signedOut");
  assert.deepEqual(await session.signIn("+201001234567", "secret"), { ok: true });
  assert.equal(session.state, "authenticated");
  assert.equal(session.userId, "u1");
  // Fence lifted: a later sign-out observed from the SDK ends the account again.
  emit(null);
  await settle();
  assert.equal(session.state, "signedOut");
});

test("a failed sign-in keeps the signed-out state and reports its kind", async () => {
  for (const kind of ["invalidCredentials", "phoneNotConfirmed", "studentAccountRequired", "sessionNotAllowed", "rateLimited", "network", "other"] as const) {
    const { authority, session } = await signedOutSession();
    const views: string[] = [];
    session.subscribe(() => views.push(rootContent(session.state, session.signingIn)));
    authority.signIn = async () => Promise.reject(new SignInFailure(kind));
    assert.deepEqual(await session.signIn("+201001234567", "x"), { ok: false, failure: kind });
    assert.equal(session.state, "signedOut");
    assert.equal(session.scope, null);
    assert.equal(session.signingIn, false);
    assert.ok(views.every((view) => view === "signIn"), `failed ${kind} never leaves sign-in`);
  }
  const { authority, session } = await signedOutSession();
  authority.signIn = async () => Promise.reject(new Error("boom"));
  assert.deepEqual(await session.signIn("+201001234567", "x"), { ok: false, failure: "other" });
});

test("a stale identity event after a rejected sign-in cannot authenticate the rejected session", async () => {
  const { authority, emit } = fakeAuthority(async () => ({ userId: "u1" }));
  const session = new SessionController(authority);
  await session.restore();
  // Observed sign-out leaves credentialsCleared false before the next sign-in attempt.
  emit(null);
  await settle();
  assert.equal(session.state, "signedOut");

  authority.signIn = async () => Promise.reject(new SignInFailure("sessionNotAllowed"));
  assert.deepEqual(await session.signIn("+201053576492", "pw"), { ok: false, failure: "sessionNotAllowed" });
  emit({ userId: "u-rejected" });
  await settle();
  assert.equal(session.state, "signedOut");
  assert.equal(session.scope, null);

  // A subsequent valid explicit sign-in still lifts the fence and authenticates cleanly.
  authority.signIn = async () => ({ userId: "u2" });
  assert.deepEqual(await session.signIn("+201053576492", "pw"), { ok: true });
  assert.equal(session.state, "authenticated");
  assert.equal(session.userId, "u2");
});

test("sign-in runs only from signed out and one at a time", async () => {
  const { authority, log, session } = await signedOutSession();
  const gate = deferred<SessionIdentity>();
  authority.signIn = (phone) => {
    log.push(`signIn:${phone}`);
    return gate.promise;
  };
  const first = session.signIn("+201001234567", "a");
  assert.equal(session.signingIn, true);
  assert.deepEqual(await session.signIn("+201001234567", "b"), { ok: false, failure: "unavailable" });
  gate.resolve({ userId: "u1" });
  assert.deepEqual(await first, { ok: true });
  assert.deepEqual(await session.signIn("+201001234567", "c"), { ok: false, failure: "unavailable" });
  assert.deepEqual(log, ["signIn:+201001234567"]);

  const restoring = new SessionController(fakeAuthority(() => new Promise(() => {})).authority);
  assert.deepEqual(await restoring.signIn("+201001234567", "a"), { ok: false, failure: "unavailable" });
  assert.deepEqual(await new SessionController(null).signIn("+201001234567", "a"), { ok: false, failure: "unavailable" });
});

test("identity events during a sign-in are left to its result", async () => {
  const { authority, emit, session } = await signedOutSession();
  const gate = deferred<SessionIdentity>();
  authority.signIn = () => gate.promise;
  const signingIn = session.signIn("+201001234567", "a");
  emit({ userId: "u9" });
  emit(null);
  await settle();
  assert.equal(session.state, "signedOut");
  gate.resolve({ userId: "u1" });
  await signingIn;
  emit({ userId: "u1" }); // the SDK's own SIGNED_IN event, delivered late
  await settle();
  assert.equal(session.userId, "u1");
  assert.equal(session.state, "authenticated");
});

test("the sign-in screen stays up until the signed-in account is exposed", async () => {
  const { session } = await signedOutSession();
  const seen = new Set<string>();
  session.subscribe(() => seen.add(rootContent(session.state, session.signingIn)));
  await session.signIn("+201001234567", "a");
  assert.deepEqual([...seen], ["signIn", "signedIn"]);
});

test("a sign-out during an in-flight sign-in cancels it and clears its session afterwards", async () => {
  const { authority, log, session } = await signedOutSession();
  const gate = deferred<SessionIdentity>();
  authority.signIn = () => {
    log.push("signIn");
    return gate.promise;
  };
  // The real authority queues sign-out behind the sign-in that is storing a session.
  authority.signOut = async () => {
    await gate.promise;
    log.push("signOut");
  };
  const signingIn = session.signIn("+201001234567", "a");
  const signingOut = session.signOut();
  gate.resolve({ userId: "u1" });
  assert.deepEqual(await signingIn, { ok: false, failure: "cancelled" });
  await signingOut;
  assert.equal(session.state, "signedOut");
  assert.equal(session.scope, null);
  assert.equal(session.signingIn, false);
  assert.deepEqual(log, ["signIn", "signOut"]);
});

test("a new account after sign-out gets a fresh scope; the previous account's cleanup ran first", async () => {
  const { authority, session } = await signedOutSession();
  let next = "u1";
  authority.signIn = async () => ({ userId: next });
  const ended: string[] = [];
  session.onAccountEnd((scope) => void ended.push(scope.userId));
  await session.signIn("+201001234567", "a");
  const first = session.scope!;
  await session.signOut();
  assert.equal(first.isActive, false);
  assert.deepEqual(ended, ["u1"]);
  next = "u2";
  await session.signIn("+201112345678", "b");
  assert.equal(session.userId, "u2");
  assert.notEqual(session.scope, first);
  assert.equal(session.scope?.isActive, true);
  assert.deepEqual(ended, ["u1"]);
});
