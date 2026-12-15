import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

import { fetchRecordOptions } from "./actions";
import type { Box } from "./validation";

/**
 * Staff keys live under the account and academy, so a late response never fills another academy's or account's view
 * and academy/account switches drop them with the rest of the academy's data. Recipient (student/parent) reads are
 * not cached beyond the open view.
 */
export const announcementKeys = {
  root: (userId: string, academyId: string) => ["announcements", userId, academyId] as const,
  context: (userId: string, academyId: string) => ["announcements", userId, academyId, "context"] as const,
  list: (userId: string, academyId: string, box: Box, status: string | null) => ["announcements", userId, academyId, "list", box, status] as const,
  detail: (userId: string, academyId: string, id: string) => ["announcements", userId, academyId, "detail", id] as const,
  reactors: (userId: string, academyId: string, id: string) => ["announcements", userId, academyId, "reactors", id] as const,
  unread: (userId: string, academyId: string) => ["announcements", userId, academyId, "unread"] as const,
  options: (userId: string, academyId: string, kind: string | null, query: string) => ["announcements", userId, academyId, "options", kind, query] as const,
  counts: (userId: string, academyId: string, audience: string) => ["announcements", userId, academyId, "counts", audience] as const,
  scope: (userId: string, academyId: string, memberId: string) => ["announcements", userId, academyId, "scope", memberId] as const,
};

export const studentNoteKeys = {
  root: ["student-notes"] as const,
  list: (academy: string | null) => ["student-notes", "list", academy] as const,
  unread: ["student-notes", "unread"] as const,
};

const RECORD_SEARCH_DEBOUNCE_MS = 250;
/** Records to attach in the composer, debounced and paged like the concern record search. */
export function useRecordOptions(userId: string, academyId: string, input: string, enabled = true) {
  const text = input.trim().slice(0, 100);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text), RECORD_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return useInfiniteQuery({
    queryKey: [...announcementKeys.root(userId, academyId), "records", text] as const,
    enabled: enabled && text === query, initialPageParam: 0, retry: false, staleTime: 30_000,
    queryFn: async ({ pageParam }) => {
      const result = await fetchRecordOptions({ academyId, query: text, offset: pageParam });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    getNextPageParam: (last, _pages, offset) => last.hasMore ? offset + last.items.length : undefined,
  });
}
