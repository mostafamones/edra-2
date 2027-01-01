import "react-native-url-polyfill/auto"; // supabase-js assigns URL.protocol, which React Native's URL lacks
import { createClient, processLock, type Session } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { AppState } from "react-native";

import { nativeFetch } from "../api/nativeFetch.ts";
import type { PublicConfiguration } from "../environment.ts";
import { AuthFailure, type AuthAuthority, type SessionIdentity } from "./authority.ts";
import { classifySessionError } from "./classify.ts";
import { isOrdinarySession } from "./jwt.ts";
import { localSignOut, serialMutations } from "./localSignOut.ts";
import { passwordSignIn, verifyStudentSession } from "./passwordSignIn.ts";
import { chunkedSecureStorage, deviceOnlyItems } from "./secureStorage.ts";

/** Student-only Keychain/Keystore key; independent of the instructor companion's `edra-auth-session`. */
export const SESSION_STORAGE_KEY = "edra-student-auth-session";

/** supabase-js names its storage lock `lock:<storageKey>`; `processLock` queues on that name process-wide. */
const STORAGE_LOCK = `lock:${SESSION_STORAGE_KEY}`;
const LOCK_TIMEOUT_MS = 10_000;

export const secureItems = deviceOnlyItems(SecureStore, SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);

/**
 * Creates the only Supabase auth client in the process: the single refresh authority. Call once.
 * Refresh runs only while the app is active (Supabase React Native guidance); a background refresh that
 * the auth server rejects is reported through `onIdentityChange(null)`.
 */
export function createSupabaseAuthority(configuration: PublicConfiguration): AuthAuthority {
  const storage = chunkedSecureStorage(secureItems);
  const client = createClient(configuration.supabaseUrl, configuration.publishableKey, {
    global: { fetch: nativeFetch },
    auth: {
      storage,
      storageKey: SESSION_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      lock: processLock,
    },
  });

  const lifecycle = (state: string | null | undefined) =>
    void (state === "active" ? client.auth.startAutoRefresh() : client.auth.stopAutoRefresh());
  AppState.addEventListener("change", lifecycle);
  lifecycle(AppState.currentState);

  const TOKEN_REFRESH_MARGIN_MS = 60_000;
  let cachedSession: { accessToken: string; expiresAtMs: number } | null = null;
  let cacheEpoch = 0;
  const invalidateCache = () => {
    cacheEpoch += 1;
    cachedSession = null;
  };
  const rememberSession = (value: Session | null, expectedEpoch?: number) => {
    if (expectedEpoch !== undefined && expectedEpoch !== cacheEpoch) return;
    if (!value || !isOrdinarySession(value.access_token)) {
      cachedSession = null;
      return;
    }
    cachedSession = {
      accessToken: value.access_token,
      expiresAtMs: typeof value.expires_at === "number" ? value.expires_at * 1000 : 0,
    };
  };
  const liveCachedToken = () =>
    cachedSession && Date.now() + TOKEN_REFRESH_MARGIN_MS < cachedSession.expiresAtMs
      ? cachedSession.accessToken
      : null;

  client.auth.onAuthStateChange((event, value) => {
    if (event === "SIGNED_OUT" || event === "PASSWORD_RECOVERY") invalidateCache();
    else rememberSession(value);
  });

  const session = async (forceRefresh: boolean): Promise<Session> => {
    if (forceRefresh) invalidateCache();
    const epoch = cacheEpoch;
    let response;
    try {
      response = forceRefresh ? await client.auth.refreshSession() : await client.auth.getSession();
    } catch (error) {
      if (epoch === cacheEpoch) cachedSession = null;
      throw new AuthFailure(classifySessionError(error));
    }
    if (response.error) {
      if (epoch === cacheEpoch) cachedSession = null;
      throw new AuthFailure(classifySessionError(response.error));
    }
    // No stored session at all; a rejected refresh was already removed by the SDK.
    if (!response.data.session) {
      if (epoch === cacheEpoch) cachedSession = null;
      throw new AuthFailure("signedOut");
    }
    // A phone-code or recovery session is refused by the database for every request; it never counts as a
    // signed-in student. The controller's `signedOut` transition clears it through the mutation queue.
    if (!isOrdinarySession(response.data.session.access_token)) {
      if (epoch === cacheEpoch) cachedSession = null;
      throw new AuthFailure("signedOut");
    }
    rememberSession(response.data.session, epoch);
    return response.data.session;
  };

  const identity = (value: Session | null): SessionIdentity | null => (value ? { userId: value.user.id } : null);

  // Every method that stores or removes a session (sign-in and sign-out) runs through this queue, so no
  // session, not even a new one for the same user, is stored while a sign-out is in progress.
  const mutate = serialMutations();

  // The SDK removes the stored session under its lock. Only when it reports an error, or throws, is the
  // same session removed here, under the same lock, never a session another sign-in wrote since.
  // Call only from inside `mutate`.
  const clearStored = () =>
    localSignOut({
      signOut: () => client.auth.signOut({ scope: "local" }),
      withLock: (work) => processLock(STORAGE_LOCK, LOCK_TIMEOUT_MS, work),
      read: () => storage.getItem(SESSION_STORAGE_KEY),
      remove: async () => {
        await storage.removeItem(SESSION_STORAGE_KEY);
        await storage.removeItem(`${SESSION_STORAGE_KEY}-user`);
        await storage.removeItem(`${SESSION_STORAGE_KEY}-code-verifier`);
      },
    });

  return {
    async restoreSession() {
      return identity(await session(false))!;
    },
    signIn: passwordSignIn(
      mutate,
      (credentials) => client.auth.signInWithPassword(credentials),
      clearStored,
      verifyStudentSession({ origin: configuration.apiOrigin, fetch: nativeFetch }),
    ),
    async accessToken(forceRefresh) {
      if (!forceRefresh) {
        const cached = liveCachedToken();
        if (cached) return cached;
      }
      return (await session(forceRefresh)).access_token;
    },
    async signOut() {
      invalidateCache();
      await mutate(clearStored);
    },
    onIdentityChange(listener) {
      // Defer: supabase-js holds its auth lock while notifying, and listeners may call back into it.
      // Coalesce: only the newest identity is delivered, so a stale event queued before a later one
      // (a refresh notification behind a sign-out) is never replayed.
      let latest: SessionIdentity | null = null;
      let scheduled = false;
      let active = true;
      const { data } = client.auth.onAuthStateChange((event, value) => {
        if (event === "INITIAL_SESSION") return;
        // If a restricted session replaces a signed-in user, immediately end ordinary account access.
        latest = event === "PASSWORD_RECOVERY" || (value && !isOrdinarySession(value.access_token))
          ? null
          : identity(value);
        if (scheduled) return;
        scheduled = true;
        setTimeout(() => {
          scheduled = false;
          if (active) listener(latest);
        }, 0);
      });
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    },
  };
}
