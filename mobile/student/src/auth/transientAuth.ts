import "react-native-url-polyfill/auto";
import { createClient } from "@supabase/supabase-js";

import { nativeFetch } from "../api/nativeFetch.ts";
import type { PublicConfiguration } from "../environment.ts";
import type { TransientAuth, TransientAuthFactory } from "./productionRegistration.ts";

/**
 * A fresh, isolated Supabase auth client per code operation (signup fallback and recovery requests).
 * It never persists or refreshes a session, has its own in-memory storage and storage key, never reads
 * the URL, and is unrelated to the app's single auth authority: a phone-code session it receives stays in
 * this object, is signed out at once and is garbage with the client. It never becomes a student session.
 */
export function transientAuthFactory(configuration: PublicConfiguration, newId: () => string): TransientAuthFactory {
  return () => {
    const memory = new Map<string, string>();
    const client = createClient(configuration.supabaseUrl, configuration.publishableKey, {
      global: { fetch: nativeFetch },
      auth: {
        storageKey: `edra-student-transient-${newId()}`,
        storage: {
          getItem: (key) => memory.get(key) ?? null,
          setItem: (key, value) => void memory.set(key, value),
          removeItem: (key) => void memory.delete(key),
        },
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        lock: async (_name, _timeout, work) => work(),
      },
    });
    return client.auth as unknown as TransientAuth;
  };
}
