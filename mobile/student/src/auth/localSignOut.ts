/**
 * Local sign-out over supabase-js without racing its storage. The SDK's `signOut({ scope: "local" })`
 * removes whatever session is stored when it takes its auth lock, then revokes it. So the caller must run
 * this inside the authority's mutation queue (`serialMutations`): nothing else may store a session between
 * the snapshot taken here and the SDK's removal. The SDK returns an error (or throws) without removing the
 * session in a few cases: an unclassified error loading the session, a lock timeout or a storage failure.
 * Only then does this remove the session itself, under the same lock, and only if the stored session is
 * still the one being signed out: a session written since is never deleted.
 */

import { jwtClaims } from "./jwt.ts";

/** Runs authority mutations one at a time, in call order. A failed mutation doesn't block the next. */
export type SerialMutations = <T>(work: () => Promise<T>) => Promise<T>;

export function serialMutations(): SerialMutations {
  let tail: Promise<unknown> = Promise.resolve();
  return (work) => {
    const run = tail.then(work, work);
    tail = run.catch(() => {});
    return run;
  };
}

export type LocalSignOutDeps = {
  /** `client.auth.signOut({ scope: "local" })`. May resolve with `{ error }` or throw. */
  signOut: () => Promise<{ error: unknown }>;
  /** Runs `work` under the SDK's storage lock for the session key (`processLock` with the same name). */
  withLock: <T>(work: () => Promise<T>) => Promise<T>;
  /** Raw stored session JSON, or null. */
  read: () => Promise<string | null>;
  /** Removes the stored session (and its companion keys). */
  remove: () => Promise<void>;
};

/** Never rejects. Resolves true when no session from before the call remains stored. */
export async function localSignOut(deps: LocalSignOutDeps): Promise<boolean> {
  // `undefined`: the stored session couldn't be read; `null`: nothing identifiable was stored.
  let target: string | null | undefined;
  try {
    target = await deps.withLock(async () => sessionKey(await deps.read()));
  } catch {
    target = undefined;
  }

  let failed = false;
  try {
    const { error } = await deps.signOut();
    failed = Boolean(error);
  } catch {
    failed = true;
  }
  if (!failed) return true;
  // Without a known target, never guess which stored session to delete.
  if (target === undefined) return false;
  if (target === null) return true;

  try {
    return await deps.withLock(async () => {
      const current = sessionKey(await deps.read());
      if (current === null) return true;
      if (current !== target) return true; // A newer session: not ours to delete.
      await deps.remove();
      return true;
    });
  } catch {
    return false;
  }
}

/**
 * A stable identity for one Supabase login session: the access token's `session_id` claim survives token
 * refreshes but changes on every sign-in. Falls back to the refresh token when the claim can't be read.
 */
export function sessionKey(raw: string | null): string | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { access_token: access, refresh_token: refresh } = value as { access_token?: unknown; refresh_token?: unknown };
  const claims = typeof access === "string" ? jwtClaims(access) : null;
  const sessionId = typeof claims?.session_id === "string" && claims.session_id ? claims.session_id : null;
  if (sessionId) return `session:${sessionId}`;
  return typeof refresh === "string" && refresh ? `refresh:${refresh}` : null;
}
