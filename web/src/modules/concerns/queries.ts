import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { browserScopeGeneration } from "@/lib/browser-scope";
import { createClient } from "@/lib/supabase/client";
import { applyChanges, prependOlder } from "./thread";
import {
  concernDetailSchema, concernHistorySchema, concernLinksSchema, concernInboxSchema, concernMessageSchema, concernSearchSchema, concernThreadSchema, concernUnreadSchema,
  type ConcernThread,
} from "./validation";
import { z } from "zod";

/**
 * Browser reads call participant-scoped database functions; each rechecks live membership and
 * participation. Every key starts with the academy and account, so the membership guard's
 * academy purge and `forgetConcernScope` remove them together.
 */
export type ConcernScope = { academyId: string; userId: string };
export type ConcernStatusFilter = "ongoing" | "settled" | "direct" | null;
/** Lists across every academy the caller belongs to. The ids end each key so the membership guard's academy purge still drops it. */
export type ConcernEverywhere = { userId: string; academyIds: readonly string[] };
export type ConcernListScope = ConcernScope | ConcernEverywhere;

const root = (scope: ConcernScope) => ["concerns", scope.academyId, scope.userId] as const;
const everywhere = (userId: string) => ["concerns", "all", userId] as const;
const listKey = (scope: ConcernListScope, ...parts: string[]) =>
  "academyIds" in scope ? [...everywhere(scope.userId), ...parts, ...scope.academyIds] : [...root(scope), ...parts];
// Null reads every academy; generated types omit argument nullability.
const academyArg = (scope: ConcernListScope) => ("academyIds" in scope ? null : scope.academyId) as string;
export const concernKeys = {
  scope: root,
  everywhere,
  inbox: (scope: ConcernListScope, status: ConcernStatusFilter) => listKey(scope, "inbox", status ?? "all"),
  unread: (scope: ConcernListScope) => listKey(scope, "unread"),
  concern: (scope: ConcernScope, concernId: string) => [...root(scope), "concern", concernId] as const,
  detail: (scope: ConcernScope, concernId: string) => [...root(scope), "concern", concernId, "detail"] as const,
  thread: (scope: ConcernScope, concernId: string) => [...root(scope), "concern", concernId, "thread"] as const,
  history: (scope: ConcernScope, concernId: string) => [...root(scope), "concern", concernId, "history"] as const,
  links: (scope: ConcernScope, concernId: string) => [...root(scope), "concern", concernId, "links"] as const,
  /** A null concern is the creation picker (management only). */
  candidates: (scope: ConcernScope, concernId: string | null, query: string) =>
    concernId ? [...root(scope), "concern", concernId, "candidates", query] as const : [...root(scope), "new", "candidates", query] as const,
  search: (scope: ConcernListScope, query: string) => listKey(scope, "search", query),
};

/** A read the database refused. `forbidden` means access ended: forget the concern's data. */
export class ConcernReadError extends Error {
  constructor(readonly code: "forbidden" | "unavailable") { super(code); }
}

// Untyped: the generated client type is too deep to instantiate here (TS2589); each call validates its result with zod.
type Rpc = (name: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
async function read<T>(call: (rpc: Rpc) => PromiseLike<{ data: unknown; error: { code?: string } | null }>, schema: z.ZodType<T>): Promise<T> {
  const db = createClient();
  const rpc = ((name: string, args?: Record<string, unknown>) => (db.rpc as unknown as (...a: unknown[]) => unknown).apply(db, [name, args])) as unknown as Rpc;
  const { data, error } = await call(rpc);
  if (error) throw new ConcernReadError(error.code === "42501" ? "forbidden" : "unavailable");
  return schema.parse(data);
}
const isForbidden = (error: unknown) => error instanceof ConcernReadError && error.code === "forbidden";
const retry = (count: number, error: unknown) => !isForbidden(error) && count < 1;

export const PAGE_SIZE = 50;
/** Closed threads stay cached (and kept current by the inbox channel) so reopening shows them at once; reopening still rechecks access and catches up from the cursor. */
const THREAD_GC_MS = 30 * 60_000;
export const loadConcernPage = (scope: ConcernScope, concernId: string, beforeSeq?: number) =>
  read((rpc) => rpc("concern_messages_page", { p_academy_id: scope.academyId, p_concern_id: concernId, p_before_seq: beforeSeq, p_limit: PAGE_SIZE }),
    concernThreadSchema);
export const loadConcernChanges = (scope: ConcernScope, concernId: string, afterRevision: number) =>
  read((rpc) => rpc("concern_message_changes", { p_academy_id: scope.academyId, p_concern_id: concernId, p_after_revision: afterRevision }),
    z.object({ messages: z.array(concernMessageSchema), hasMore: z.boolean(), cursor: z.number().int() }));
export const loadConcernDetail = (scope: ConcernScope, concernId: string) =>
  read((rpc) => rpc("concern_detail", { p_academy_id: scope.academyId, p_concern_id: concernId }), concernDetailSchema);
export const loadConcernHistory = (scope: ConcernScope, concernId: string) =>
  read((rpc) => rpc("concern_history", { p_academy_id: scope.academyId, p_concern_id: concernId }), concernHistorySchema);
export const loadConcernLinks = (scope: ConcernScope, concernId: string) =>
  read((rpc) => rpc("concern_links", { p_academy_id: scope.academyId, p_concern_id: concernId }), concernLinksSchema);
/** A null concern searches for a concern being created; generated types omit argument nullability. */
const loadConcernLinkCandidates = (scope: ConcernScope, concernId: string | null, query: string, offset: number) =>
  read((rpc) => rpc("concern_record_search", { p_academy_id: scope.academyId, p_concern_id: concernId as string, p_query: query, p_offset: offset }),
    z.object({ items: concernLinksSchema, hasMore: z.boolean() }));
export const loadConcernUnread = (scope: ConcernListScope) =>
  read((rpc) => rpc("concern_unread", { p_academy_id: academyArg(scope) }), concernUnreadSchema);
export const loadConcernSearch = (scope: ConcernListScope, query: string) =>
  read((rpc) => rpc("search_concerns", { p_academy_id: academyArg(scope), p_query: query }), concernSearchSchema);

/** Drops one concern's cached data after access ends, and refreshes the lists that showed it. */
export async function forgetConcern(queryClient: QueryClient, scope: ConcernScope, concernId: string) {
  const key = concernKeys.concern(scope, concernId);
  const cancelled = queryClient.cancelQueries({ queryKey: key });
  queryClient.removeQueries({ queryKey: key });
  await cancelled;
  void invalidateConcernLists(queryClient, scope);
}

/** Cancels and removes everything for an academy/account scope, e.g. when the panel switches academy. */
export async function forgetConcernScope(queryClient: QueryClient, scope: ConcernScope) {
  const cancelled = queryClient.cancelQueries({ queryKey: concernKeys.scope(scope) });
  queryClient.removeQueries({ queryKey: concernKeys.scope(scope) });
  await cancelled;
}

/** Refreshes lists and counts without refetching open threads (those sync incrementally). */
export const invalidateConcernLists = (queryClient: QueryClient, scope: ConcernScope) => Promise.all([
  queryClient.invalidateQueries({ queryKey: concernKeys.scope(scope), predicate: (query) => query.queryKey[3] !== "concern" }),
  queryClient.invalidateQueries({ queryKey: everywhere(scope.userId) }),
]);

const syncing = new Map<string, Promise<void>>();

/**
 * Fetches every change after the cached cursor, in commit order, until caught up. Concurrent calls
 * for one thread share a run. Results only update a cache entry that still exists, so a response
 * arriving after an academy switch or removal populates nothing.
 */
export function syncConcernThread(queryClient: QueryClient, scope: ConcernScope, concernId: string): Promise<void> {
  const key = concernKeys.thread(scope, concernId);
  const id = JSON.stringify(key);
  const running = syncing.get(id);
  if (running) return running.then(() => syncConcernThread(queryClient, scope, concernId));
  const generation = browserScopeGeneration();
  const run = (async () => {
    for (let round = 0; round < 20; round += 1) {
      const thread = queryClient.getQueryData<ConcernThread>(key);
      if (!thread) return;
      const queryAtStart = queryClient.getQueryCache().find({ queryKey: key, exact: true });
      let changes;
      try {
        changes = await loadConcernChanges(scope, concernId, thread.cursor);
      } catch (error) {
        if (generation !== browserScopeGeneration() || queryAtStart !== queryClient.getQueryCache().find({ queryKey: key, exact: true })) return;
        if (isForbidden(error)) await forgetConcern(queryClient, scope, concernId);
        return;
      }
      if (generation !== browserScopeGeneration() || queryAtStart !== queryClient.getQueryCache().find({ queryKey: key, exact: true })) return;
      queryClient.setQueryData<ConcernThread>(key, (current) => current && applyChanges(current, changes));
      if (!changes.hasMore) return;
    }
  })().finally(() => syncing.delete(id));
  syncing.set(id, run);
  return run;
}

export const isConcernDenied = isForbidden;

function useForgetOnDenied(scope: ConcernScope, concernId: string, error: unknown) {
  const queryClient = useQueryClient();
  const denied = isForbidden(error);
  useEffect(() => { if (denied) void forgetConcern(queryClient, scope, concernId); }, [denied, queryClient, scope, concernId]);
}

/** The newest messages; live updates arrive through `syncConcernThread`, so the window is never refetched wholesale. */
export function useConcernThread(scope: ConcernScope, concernId: string | null, enabled = true) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: concernKeys.thread(scope, concernId ?? ""),
    queryFn: () => loadConcernPage(scope, concernId!),
    enabled: !!concernId && enabled,
    staleTime: Infinity,
    gcTime: THREAD_GC_MS,
    refetchOnWindowFocus: false,
    retry,
  });
  useForgetOnDenied(scope, concernId ?? "", query.error);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<unknown>(null);
  const loadOlder = async () => {
    const key = concernKeys.thread(scope, concernId ?? "");
    const thread = queryClient.getQueryData<ConcernThread>(key);
    if (!concernId || !thread?.hasMore || loadingOlder) return;
    const generation = browserScopeGeneration();
    const queryAtStart = queryClient.getQueryCache().find({ queryKey: key, exact: true });
    setLoadingOlder(true);
    setOlderError(null);
    try {
      const page = await loadConcernPage(scope, concernId, thread.messages[0]?.seq);
      if (generation !== browserScopeGeneration() || queryAtStart !== queryClient.getQueryCache().find({ queryKey: key, exact: true })) return;
      queryClient.setQueryData<ConcernThread>(key, (current) => current && prependOlder(current, page));
    } catch (error) {
      if (generation !== browserScopeGeneration() || queryAtStart !== queryClient.getQueryCache().find({ queryKey: key, exact: true })) return;
      setOlderError(error);
      if (isForbidden(error)) await forgetConcern(queryClient, scope, concernId);
    } finally {
      setLoadingOlder(false);
    }
  };
  return { ...query, loadOlder, loadingOlder, olderError };
}

/** Concern, current participants and read receipts. */
export function useConcernDetail(scope: ConcernScope, concernId: string | null, enabled = true) {
  const query = useQuery({
    queryKey: concernKeys.detail(scope, concernId ?? ""),
    queryFn: () => loadConcernDetail(scope, concernId!),
    enabled: !!concernId && enabled,
    retry,
  });
  useForgetOnDenied(scope, concernId ?? "", query.error);
  return query;
}

/** The formal concern's records, resolved for the reader. Changes arrive as a `links` broadcast; focus also rechecks them. */
export function useConcernLinks(scope: ConcernScope, concernId: string, enabled = true) {
  const query = useQuery({ queryKey: concernKeys.links(scope, concernId), queryFn: () => loadConcernLinks(scope, concernId), enabled, retry, refetchOnWindowFocus: "always" });
  useForgetOnDenied(scope, concernId, query.error);
  return query;
}

/** Search all record kinds together. A fresh query never exposes selectable rows from the previous search. */
export function useConcernLinkCandidates(scope: ConcernScope, concernId: string | null, input: string) {
  const text = input.trim().slice(0, 100);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return useInfiniteQuery({ queryKey: concernKeys.candidates(scope, concernId, text),
    enabled: text === query, initialPageParam: 0, retry, staleTime: 30_000,
    queryFn: ({ pageParam }) => loadConcernLinkCandidates(scope, concernId, text, pageParam),
    getNextPageParam: (last, _pages, offset) => last.hasMore ? offset + last.items.length : undefined });
}

/** Lifecycle and membership history; refetched whenever detail changes. */
export function useConcernHistory(scope: ConcernScope, concernId: string, enabled = true) {
  const query = useQuery({ queryKey: concernKeys.history(scope, concernId), queryFn: () => loadConcernHistory(scope, concernId), enabled, retry });
  useForgetOnDenied(scope, concernId, query.error);
  return query;
}

/** The caller's concerns by latest activity, optionally filtered to Ongoing or Settled. */
export function useConcernInbox(scope: ConcernListScope, status: ConcernStatusFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: concernKeys.inbox(scope, status),
    enabled,
    initialPageParam: null as { updatedAt: string; id: string } | null,
    queryFn: ({ pageParam }) => read((rpc) => rpc("concern_inbox", {
      p_academy_id: academyArg(scope), p_status: status ?? undefined, p_limit: PAGE_SIZE,
      p_before_updated_at: pageParam?.updatedAt, p_before_id: pageParam?.id,
    }), concernInboxSchema),
    getNextPageParam: (page) => {
      const last = page.concerns.at(-1);
      return page.hasMore && last ? { updatedAt: last.updatedAt, id: last.id } : undefined;
    },
    retry,
  });
}

export const useConcernUnread = (scope: ConcernListScope) =>
  useQuery({ queryKey: concernKeys.unread(scope), queryFn: () => loadConcernUnread(scope), retry });

const SEARCH_DEBOUNCE_MS = 250;
/** Debounced; results are not retained once the search closes. */
export function useConcernSearch(scope: ConcernListScope, input: string, enabled = true) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(input.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const result = useQuery({
    queryKey: concernKeys.search(scope, query),
    queryFn: () => loadConcernSearch(scope, query),
    enabled: enabled && query === input.trim() && query.length >= 2 && query.length <= 100,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry,
  });
  const isDebouncing = query !== input.trim();
  return { ...result, data: enabled && !isDebouncing ? result.data : undefined, isDebouncing };
}

/** Loads a chat's detail and newest messages so the panel can show it without a loading step. */
export async function primeConcern(queryClient: QueryClient, scope: ConcernScope, concernId: string) {
  await Promise.all([
    queryClient.fetchQuery({ queryKey: concernKeys.detail(scope, concernId), queryFn: () => loadConcernDetail(scope, concernId), staleTime: 0, retry: false }),
    primeConcernThread(queryClient, scope, concernId),
  ]);
}

/** Loads (or catches up) a chat's newest messages. */
export async function primeConcernThread(queryClient: QueryClient, scope: ConcernScope, concernId: string) {
  const thread = concernKeys.thread(scope, concernId);
  await (queryClient.getQueryData(thread) ? syncConcernThread(queryClient, scope, concernId)
    : queryClient.fetchQuery({ queryKey: thread, queryFn: () => loadConcernPage(scope, concernId), staleTime: Infinity, gcTime: THREAD_GC_MS, retry: false }));
}

/** Search jumps bridge every missing page before changing the visible window. Never advance the
 * revision cursor from a historical page: later changes must still replay against the whole window. */
export async function loadConcernTarget(queryClient: QueryClient, scope: ConcernScope, concernId: string, target: { messageId: string; seq?: number | null }, isCurrent = () => true) {
  const key = concernKeys.thread(scope, concernId);
  const pageAtTarget = target.seq != null ? await loadConcernPage(scope, concernId, target.seq + 1) : null;
  if (!isCurrent()) return;
  let current = queryClient.getQueryData<ConcernThread>(key);
  if (!current) {
    await queryClient.fetchQuery({ queryKey: key, queryFn: () => loadConcernPage(scope, concernId), staleTime: Infinity, gcTime: THREAD_GC_MS });
    current = queryClient.getQueryData<ConcernThread>(key);
  }
  while (isCurrent() && current?.hasMore && !current.messages.some((message) => message.id === target.messageId)
    && (target.seq == null || (current.messages[0]?.seq ?? Infinity) > target.seq + 1)) {
    const before = current.messages[0]?.seq;
    const page = await loadConcernPage(scope, concernId, before);
    if (!isCurrent()) return;
    if (page.messages.length === 0 || page.messages[0]?.seq === before) throw new ConcernReadError("unavailable");
    queryClient.setQueryData<ConcernThread>(key, (existing) => existing && prependOlder(existing, page));
    current = queryClient.getQueryData<ConcernThread>(key);
  }
  if (!isCurrent()) return;
  if (pageAtTarget && (current?.messages[0]?.seq ?? Infinity) > (pageAtTarget.messages[0]?.seq ?? Infinity)) {
    queryClient.setQueryData<ConcernThread>(key, (existing) => existing && prependOlder(existing, pageAtTarget));
  }
  if (!queryClient.getQueryData<ConcernThread>(key)?.messages.some((message) => message.id === target.messageId)) throw new ConcernReadError("unavailable");
}
