import type { ExamAnswerPatch } from "../../api/exams.ts";
import type { Answer, Command, Draft } from "./drafts.ts";

/**
 * Pending exam work kept on this device so an app restart, crash or lost response can recover it. One entry
 * per verified account and attempt holds only what recovery needs: drafts with their acknowledged baselines,
 * the immutable in-flight command, a submission intent and an undelivered departure. Never questions,
 * solutions, auth tokens or editor tokens. Entries are removed when everything is acknowledged, on
 * finalization, and on sign-out or account change (`purgeJournals`). Pending entries never count as
 * answers: only server-acknowledged answers do.
 */

export const JOURNAL_SCHEMA = 1;

export type JournalEntry = {
  schema: typeof JOURNAL_SCHEMA;
  accountId: string;
  attemptId: string;
  examId: string;
  drafts: Record<string, Draft>;
  seq: number;
  inflight: Command | null;
  /** Confirmed submission: frozen answers flush, then this key is sent (and retried unchanged). */
  submission: { key: string | null; expectedVersion: number | null; generation: number } | null;
  /** A recorded-but-unacknowledged departure, redelivered with the same event id. */
  departure: { eventId: string; questionId: string | null; generation: number } | null;
  updatedAt: number;
};

/** Storage behind the journal: app-private files in production, memory in tests. */
export type JournalStore = {
  get(key: string): Promise<unknown>;
  put(key: string, value: JournalEntry): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
};

export const journalKey = (accountId: string, attemptId: string) => `${accountId}:${attemptId}`;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
const isCount = (v: unknown, min = 0): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min;
const keysOnly = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every((key) => allowed.includes(key));

function isAnswer(v: unknown): v is Answer {
  return isRecord(v) && keysOnly(v, ["choiceId", "text"])
    && (v.choiceId === null || isId(v.choiceId))
    && (v.text === null || (typeof v.text === "string" && v.text.length <= 10_000));
}

function isPatch(v: unknown): v is ExamAnswerPatch {
  if (!isRecord(v) || !isId(v.questionId)) return false;
  if ("text" in v) return keysOnly(v, ["questionId", "text"]) && (v.text === null || (typeof v.text === "string" && v.text.length <= 10_000));
  return keysOnly(v, ["questionId", "choiceId"]) && (v.choiceId === null || isId(v.choiceId));
}

function isCommand(v: unknown): v is Command {
  return isRecord(v) && keysOnly(v, ["key", "generation", "expectedVersion", "answers", "seqs"])
    && isId(v.key) && isCount(v.generation, 1) && isCount(v.expectedVersion)
    && Array.isArray(v.answers) && v.answers.length >= 1 && v.answers.length <= 300 && v.answers.every(isPatch)
    && isRecord(v.seqs) && Object.values(v.seqs).every((seq) => isCount(seq));
}

export function isJournalEntry(v: unknown): v is JournalEntry {
  if (!isRecord(v) || v.schema !== JOURNAL_SCHEMA) return false;
  if (!keysOnly(v, ["schema", "accountId", "attemptId", "examId", "drafts", "seq", "inflight", "submission", "departure", "updatedAt"])) return false;
  if (!isId(v.accountId) || !isId(v.attemptId) || !isId(v.examId) || !isCount(v.seq)) return false;
  if (typeof v.updatedAt !== "number" || !Number.isFinite(v.updatedAt)) return false;
  if (!isRecord(v.drafts)) return false;
  for (const draft of Object.values(v.drafts)) {
    if (!isRecord(draft) || !keysOnly(draft, ["value", "baseline", "seq"]) || !isAnswer(draft.value) || !isAnswer(draft.baseline) || !isCount(draft.seq)) return false;
  }
  if (v.inflight !== null && !isCommand(v.inflight)) return false;
  const s = v.submission;
  if (s !== null && !(isRecord(s) && keysOnly(s, ["key", "expectedVersion", "generation"]) && (s.key === null || isId(s.key))
    && (s.expectedVersion === null || isCount(s.expectedVersion)) && isCount(s.generation, 1))) return false;
  const d = v.departure;
  if (d !== null && !(isRecord(d) && keysOnly(d, ["eventId", "questionId", "generation"]) && isId(d.eventId)
    && (d.questionId === null || isId(d.questionId)) && isCount(d.generation, 1))) return false;
  return true;
}

/**
 * The account's entry for an attempt. An entry of another schema, shape, account or attempt is discarded
 * rather than guessed at; `discarded` lets the caller say so.
 */
export async function readJournal(store: JournalStore, accountId: string, attemptId: string) {
  const key = journalKey(accountId, attemptId);
  const value = await store.get(key);
  if (value === undefined || value === null) return { entry: null, discarded: false };
  if (isJournalEntry(value) && value.accountId === accountId && value.attemptId === attemptId) return { entry: value, discarded: false };
  await store.delete(key);
  return { entry: null, discarded: true };
}

/** Removes every entry that does not belong to `accountId` (all of them when nobody is signed in). */
export async function purgeJournals(store: JournalStore, accountId: string | null) {
  const keys = await store.keys();
  await Promise.all(keys.filter((key) => !accountId || !key.startsWith(`${accountId}:`)).map((key) => store.delete(key)));
}

/** In-memory store (tests, and the fallback when app storage is unavailable: nothing survives a restart). */
export function memoryJournal(): JournalStore & { entries: Map<string, unknown> } {
  const entries = new Map<string, unknown>();
  return {
    entries,
    get: async (key) => (entries.has(key) ? structuredClone(entries.get(key)) : undefined),
    put: async (key, value) => void entries.set(key, structuredClone(value)),
    delete: async (key) => void entries.delete(key),
    keys: async () => [...entries.keys()],
  };
}

/**
 * The editor claim token per account and attempt, so a restart can resume the same claim instead of waiting
 * out the lease. Production keeps it in the platform secure store; it is a credential and never goes in the
 * journal, logs or URLs.
 */
export type EditorTokenStore = {
  get(accountId: string, examId: string): Promise<string | null>;
  set(accountId: string, examId: string, token: string): Promise<void>;
  delete(accountId: string, examId: string): Promise<void>;
  /** Removes every token (sign-out, account change). */
  clear(): Promise<void>;
};

export function memoryTokens(): EditorTokenStore & { entries: Map<string, string> } {
  const entries = new Map<string, string>();
  const key = (a: string, e: string) => `${a}:${e}`;
  return {
    entries,
    get: async (a, e) => entries.get(key(a, e)) ?? null,
    set: async (a, e, t) => void entries.set(key(a, e), t),
    delete: async (a, e) => void entries.delete(key(a, e)),
    clear: async () => entries.clear(),
  };
}
