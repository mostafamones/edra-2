import "@tanstack/react-start/server-only";
import * as requestMod from "./request";

/**
 * Request-scoped memoization that falls back cleanly to direct execution when called outside an
 * active request store (e.g. unit tests that mock `@/lib/server/request` without `tryRequestCache`).
 */
export function tryRequestCache<F extends (...args: never[]) => unknown>(fn: F): F {
  try {
    if (typeof requestMod.tryRequestCache === "function") return requestMod.tryRequestCache(fn);
  } catch {
    // Vitest partial mock without tryRequestCache export
  }
  try {
    if (typeof requestMod.requestCache === "function") {
      const cached = requestMod.requestCache(fn);
      return ((...args: Parameters<F>) => {
        try {
          return cached(...args);
        } catch {
          return fn(...args);
        }
      }) as F;
    }
  } catch {
    // Vitest partial mock without requestCache export
  }
  return fn;
}
