import "react-native-url-polyfill/auto"; // supabase-js assigns URL.protocol, which React Native's URL lacks
import { createClient, processLock, type Session } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { AppState } from "react-native";

import type { PublicConfiguration } from "../environment.ts";
import { AuthFailure, type AuthAuthority, type SessionIdentity } from "./authority.ts";
import { classifySessionError } from "./classify.ts";
import { chunkedSecureStorage, deviceOnlyItems } from "./secureStorage.ts";

/** Student-only Keychain/Keystore key; independent of the instructor companion's `edra-auth-session`. */
export const SESSION_STORAGE_KEY = "edra-student-auth-session";

export const secureItems = deviceOnlyItems(SecureStore, SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);

/**
 * Creates the only Supabase auth client in the process: the single refresh authority. Call once.
 * Refresh runs only while the app is active (Supabase React Native guidance); a background refresh that
 * the auth server rejects is reported through `onIdentityChange(null)`.
 */
export function createSupabaseAuthority(configuration: PublicConfiguration): AuthAuthority {
  const storage = chunkedSecureStorage(secureItems);
  const client = createClient(configuration.supabaseUrl, configuration.publishableKey, {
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

  const session = async (forceRefresh: boolean): Promise<Session> => {
    let response;
    try {
      response = forceRefresh ? await client.auth.refreshSession() : await client.auth.getSession();
    } catch (error) {
      throw new AuthFailure(classifySessionError(error));
    }
    if (response.error) throw new AuthFailure(classifySessionError(response.error));
    // No stored session at all; a rejected refresh was already removed by the SDK.
    if (!response.data.session) throw new AuthFailure("signedOut");
    return response.data.session;
  };

  const identity = (value: Session | null): SessionIdentity | null => (value ? { userId: value.user.id } : null);

  return {
    async restoreSession() {
      return identity(await session(false))!;
    },
    async accessToken(forceRefresh) {
      return (await session(forceRefresh)).access_token;
    },
    async signOut() {
      try {
        await client.auth.signOut({ scope: "local" });
      } catch {}
      // The contract always clears local credentials, even if the SDK returned early with an error.
      try {
        await storage.removeItem(SESSION_STORAGE_KEY);
      } catch {}
    },
    onIdentityChange(listener) {
      const { data } = client.auth.onAuthStateChange((event, value) => {
        // A recovery session never grants ordinary student access; its flow will own it explicitly.
        if (event === "INITIAL_SESSION" || event === "PASSWORD_RECOVERY") return;
        // Defer: supabase-js holds its auth lock while notifying, and listeners may call back into it.
        setTimeout(() => listener(identity(value)), 0);
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
