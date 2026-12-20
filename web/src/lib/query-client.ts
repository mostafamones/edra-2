import { QueryClient } from "@tanstack/react-query";
import { advanceBrowserScope } from "./browser-scope";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        retry: 1,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

export function getQueryClient() {
  if (typeof window === "undefined") {
    return makeQueryClient();
  }

  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}

/** Call after sign-out so another account cannot see the previous account's cached data. */
export function clearBrowserQueryCache() {
  advanceBrowserScope();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("edra-session-reset"));
  browserQueryClient?.clear();
}
