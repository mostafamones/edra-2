import type { ReactNode } from "react";
import { useQueries, type UseQueryOptions } from "@tanstack/react-query";

/**
 * Holds a page until every listed query has answered, so its sections appear together.
 * It only waits: each section still renders its own error. Sections read the same cache entries.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function QueryGate({ queries, fallback, children }: { queries: UseQueryOptions<any, any, any, any>[]; fallback: ReactNode; children: ReactNode }) {
  const pending = useQueries({ queries, combine: (results) => results.some((result) => result.isPending && result.fetchStatus !== "idle") });
  return pending ? fallback : children;
}
