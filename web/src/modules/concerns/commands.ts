import { browserScopeGeneration } from "@/lib/browser-scope";
import { useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import {
  addConcernParticipants, linkConcernEntity, updateConcernLinks, recoverConcern, unlinkConcernEntity, removeConcernParticipant, renameConcern, reopenConcern, setConcernMuted, settleConcern,
  createConcern, startDirectConcern, deleteConcernMessage, editConcernMessage, markConcernRead, sendConcernMessage, setConcernReaction,
} from "./actions";
import { discardConcernUpload, finishConcernUpload, startConcernUpload } from "./media-actions";
import { forgetConcern, invalidateConcernLists, concernKeys, primeConcern, type ConcernScope } from "./queries";
import { mergeMessages, withRetry } from "./thread";
import type { ConcernDetail, ConcernLinkKind, ConcernMessage, ConcernRecordRef, ConcernThread, CreateConcernInput, SendMessageInput, StartDirectInput } from "./validation";

type Body = { body: string | null; mentions: string[] };

export function toggleReaction(reactions: ConcernMessage["reactions"], emoji: string, userId: string, on: boolean) {
  const next = reactions.map((reaction) => reaction.emoji !== emoji ? reaction
    : { ...reaction, userIds: on ? [...new Set([...reaction.userIds, userId])] : reaction.userIds.filter((id) => id !== userId) }).filter((reaction) => reaction.userIds.length > 0);
  return on && !next.some((reaction) => reaction.emoji === emoji) ? [...next, { emoji, userIds: [userId] }] : next;
}

/**
 * Commands for one concern. The scope is captured when each call starts: a result arriving after
 * an academy switch or removal only updates that scope's cache entries, and only if they still exist.
 * Messages update the cached window in place (higher revision wins). Edits, deletions and reactions
 * show at once and are rolled back if refused; sends are shown as pending by the conversation.
 */
export function useConcernCommands(scope: ConcernScope, concernId: string, onDenied?: () => void) {
  const queryClient = useQueryClient();
  const cacheIdentity = () => queryClient.getQueryCache().find({ queryKey: concernKeys.detail(scope, concernId), exact: true });
  const readScope = `${scope.academyId}:${scope.userId}:${concernId}`;
  const lastRead = useRef({ scope: readScope, seq: 0 });

  async function settle<T extends { ok: boolean; code?: string; message?: unknown }>(target: ConcernScope, result: T, generation: number, original: ReturnType<typeof cacheIdentity>) {
    if (generation !== browserScopeGeneration() || original !== cacheIdentity()) return result;
    if (result.ok) {
      const message = (result as unknown as { message: ConcernThread["messages"][number] }).message;
      queryClient.setQueryData<ConcernThread>(concernKeys.thread(target, concernId), (current) => current && mergeMessages(current, [message]));
      void invalidateConcernLists(queryClient, target);
    } else if (result.code === "forbidden") {
      onDenied?.();
      await forgetConcern(queryClient, target, concernId);
    } else if (result.code === "concern_settled") {
      void queryClient.invalidateQueries({ queryKey: concernKeys.detail(target, concernId) });
    }
    return result;
  }

  /** Applies a change to the cached message now; the returned undo restores it unless the server already moved it on. */
  function optimistic(target: ConcernScope, messageId: string, change: (message: ConcernMessage) => ConcernMessage) {
    const key = concernKeys.thread(target, concernId);
    let before: ConcernMessage | undefined;
    queryClient.setQueryData<ConcernThread>(key, (current) => current && { ...current, messages: current.messages.map((message) => message.id === messageId ? change(before = message) : message) });
    return () => queryClient.setQueryData<ConcernThread>(key, (current) => current && before && {
      ...current, messages: current.messages.map((message) => message.id === messageId && message.revision === before!.revision ? before! : message),
    });
  }
  async function guarded<T extends { ok: boolean; code?: string; message?: unknown }>(target: ConcernScope, messageId: string, change: (message: ConcernMessage) => ConcernMessage, call: () => Promise<T>) {
    const generation = browserScopeGeneration();
    const original = cacheIdentity();
    const undo = optimistic(target, messageId, change);
    const result = await withRetry(call);
    if (!result.ok && generation === browserScopeGeneration() && original === cacheIdentity()) undo();
    return settle(target, result, generation, original);
  }

  return {
    /** Generate `messageId` once per message (newUuid) and reuse it for manual retries. */
    send: async (input: Body & { messageId: string; replyToId: string | null; attachmentIds: string[]; records: ConcernRecordRef[] }) => {
      const target = { ...scope };
      const generation = browserScopeGeneration();
      const original = cacheIdentity();
      const payload: SendMessageInput = { academyId: target.academyId, concernId, ...input };
      return settle(target, await withRetry(() => sendConcernMessage(payload)), generation, original);
    },
    edit: async (messageId: string, input: Body) => {
      const target = { ...scope };
      return guarded(target, messageId, (message) => ({ ...message, ...input, editedAt: new Date().toISOString() }),
        () => editConcernMessage({ academyId: target.academyId, concernId, messageId, ...input }));
    },
    remove: async (messageId: string) => {
      const target = { ...scope };
      return guarded(target, messageId, (message) => ({ ...message, body: null, deletedAt: new Date().toISOString(), attachments: [], records: [], reactions: [] }),
        () => deleteConcernMessage({ academyId: target.academyId, concernId, messageId }));
    },
    react: async (messageId: string, emoji: string, on: boolean) => {
      const target = { ...scope };
      return guarded(target, messageId, (message) => ({ ...message, reactions: toggleReaction(message.reactions, emoji, target.userId, on) }),
        () => setConcernReaction({ academyId: target.academyId, concernId, messageId, emoji, on }));
    },
    /** Call with the latest message seq actually shown; repeated or lower values send nothing. */
    markRead: async (seq: number) => {
      const target = { ...scope };
      const generation = browserScopeGeneration();
      const original = cacheIdentity();
      if (lastRead.current.scope !== readScope) lastRead.current = { scope: readScope, seq: 0 };
      const own = queryClient.getQueryData<ConcernDetail>(concernKeys.detail(target, concernId))
        ?.participants.find((participant) => participant.userId === target.userId)?.lastReadSeq ?? 0;
      if (seq <= Math.max(own, lastRead.current.seq)) return null;
      const progress = lastRead.current;
      progress.seq = seq;
      const result = await withRetry(() => markConcernRead({ academyId: target.academyId, concernId, seq }));
      if (generation !== browserScopeGeneration() || original !== cacheIdentity()) return result;
      if (result.ok) {
        queryClient.setQueryData<ConcernDetail>(concernKeys.detail(target, concernId), (current) => current && {
          ...current,
          participants: current.participants.map((participant) => participant.userId === target.userId
            ? { ...participant, lastReadSeq: result.lastReadSeq, readAt: result.readAt } : participant),
        });
        void invalidateConcernLists(queryClient, target);
      } else {
        // Allow a later attempt to try again.
        progress.seq = Math.min(progress.seq, own);
        if (result.code === "forbidden") { onDenied?.(); await forgetConcern(queryClient, target, concernId); }
      }
      return result;
    },
  };
}

/**
 * Upload steps for one concern. Each is retry-safe by attachment id. A `forbidden` result forgets
 * the concern, like other commands; results for a replaced scope change nothing.
 */
export function useConcernMedia(scope: ConcernScope, concernId: string, onDenied?: () => void) {
  const queryClient = useQueryClient();
  const run = async <T extends { ok: boolean; code?: string }>(call: (academyId: string) => Promise<T>) => {
    const target = { ...scope };
    const generation = browserScopeGeneration();
    const result = await withRetry(() => call(target.academyId));
    if (generation === browserScopeGeneration() && result.code === "forbidden") { onDenied?.(); await forgetConcern(queryClient, target, concernId); }
    else if (generation === browserScopeGeneration() && result.code === "concern_settled") void queryClient.invalidateQueries({ queryKey: concernKeys.detail(target, concernId) });
    return result;
  };
  return {
    start: (input: { attachmentId: string; kind: "file" | "voice"; name: string; bytes: number }) =>
      run((academyId) => startConcernUpload({ academyId, concernId, ...input })),
    finish: (attachmentId: string) => run((academyId) => finishConcernUpload({ academyId, concernId, attachmentId })),
    /** Best effort; unsent uploads also expire on the server after a day. */
    discard: (attachmentId: string) => run((academyId) => discardConcernUpload({ academyId, concernId, attachmentId })),
  };
}

/** Creates a concern with its opening message. Generate both ids once and reuse them on retry. */
export function useCreateConcern(scope: ConcernScope) {
  const queryClient = useQueryClient();
  /** A `userId` sends to that person's private chat. On success the chat is already loaded, so it opens without a loading step. */
  return async (input: Omit<CreateConcernInput, "academyId"> | Omit<StartDirectInput, "academyId">) => {
    const target = { ...scope };
    const generation = browserScopeGeneration();
    const result = await withRetry(() => "userId" in input ? startDirectConcern({ ...input, academyId: target.academyId }) : createConcern({ ...input, academyId: target.academyId }));
    if (result.ok && generation === browserScopeGeneration()) {
      void invalidateConcernLists(queryClient, target);
      // A failed preload only means the conversation loads itself.
      await primeConcern(queryClient, { ...target, academyId: result.academyId ?? target.academyId }, result.concernId).catch(() => undefined);
    }
    return result;
  };
}

/** Refreshes what a lifecycle or membership change affects, never the message window. */
function refreshConcern(queryClient: ReturnType<typeof useQueryClient>, scope: ConcernScope, concernId: string) {
  void queryClient.invalidateQueries({ queryKey: concernKeys.detail(scope, concernId) });
  void queryClient.invalidateQueries({ queryKey: concernKeys.history(scope, concernId) });
  void queryClient.invalidateQueries({ queryKey: concernKeys.links(scope, concernId) });
  void invalidateConcernLists(queryClient, scope);
}

/**
 * Participant management and settlement/reopening for one concern. Each call takes a `requestId`
 * generated once per attempt; reuse it to retry an uncertain result. `stale`, `not_permitted` and
 * `concern_settled` refresh the detail so the panel shows the current state and capabilities.
 */
export function useConcernLifecycle(scope: ConcernScope, concernId: string, onDenied?: () => void) {
  const queryClient = useQueryClient();
  const cacheIdentity = () => queryClient.getQueryCache().find({ queryKey: concernKeys.detail(scope, concernId), exact: true });
  const run = async <T extends { ok: boolean; code?: string }>(call: (target: ConcernScope) => Promise<T>) => {
    const target = { ...scope };
    const generation = browserScopeGeneration();
    const original = cacheIdentity();
    const result = await withRetry(() => call(target));
    if (generation !== browserScopeGeneration() || original !== cacheIdentity()) return result;
    if (result.code === "forbidden") { onDenied?.(); await forgetConcern(queryClient, target, concernId); }
    else if (result.ok || result.code !== "unavailable") refreshConcern(queryClient, target, concernId);
    return result;
  };
  return {
    add: (userIds: string[], requestId: string) =>
      run((target) => addConcernParticipants({ academyId: target.academyId, concernId, userIds, requestId })),
    remove: (userId: string, requestId: string) =>
      run((target) => removeConcernParticipant({ academyId: target.academyId, concernId, userId, requestId })),
    settle: (outcome: string, expectedVersion: number, requestId: string) =>
      run((target) => settleConcern({ academyId: target.academyId, concernId, outcome, expectedVersion, requestId })),
    reopen: (reason: string, expectedVersion: number, requestId: string) =>
      run((target) => reopenConcern({ academyId: target.academyId, concernId, reason, expectedVersion, requestId })),
    rename: (title: string, requestId: string) =>
      run((target) => renameConcern({ academyId: target.academyId, concernId, title, requestId })),
    /** Idempotent: a retry sets the same value. */
    mute: (muted: boolean) => run((target) => setConcernMuted({ academyId: target.academyId, concernId, muted })),
    /** Idempotent: a retry links or unlinks the same record. */
    link: (kind: ConcernLinkKind, entityId: string) => run((target) => linkConcernEntity({ academyId: target.academyId, concernId, kind, entityId })),
    unlink: (kind: ConcernLinkKind, entityId: string) => run((target) => unlinkConcernEntity({ academyId: target.academyId, concernId, kind, entityId })),
    /** Concern settings: removals then additions in one change. Idempotent, so a retry applies the same change. */
    updateLinks: (add: ConcernRecordRef[], remove: ConcernRecordRef[]) =>
      run((target) => updateConcernLinks({ academyId: target.academyId, concernId, add, remove })),
  };
}

/**
 * Owner recovery of one concern by id. The database checks the current Owner role; a result for a
 * previous academy/account scope is returned but changes nothing.
 */
export function useRecoverConcern(scope: ConcernScope) {
  const queryClient = useQueryClient();
  return async (concernId: string, requestId: string) => {
    const target = { ...scope };
    const generation = browserScopeGeneration();
    const result = await withRetry(() => recoverConcern({ academyId: target.academyId, concernId, requestId }));
    if (result.ok && generation === browserScopeGeneration()) refreshConcern(queryClient, target, concernId);
    return result;
  };
}
