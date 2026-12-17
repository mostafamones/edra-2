import { Directory, File, Paths } from "expo-file-system";
import { AppState } from "react-native";

import { EdraExamLifecycle } from "../../../modules/edra-exam-lifecycle/index.ts";
import type { ExamsService } from "../../api/exams.ts";
import type { SecureItems } from "../../auth/secureStorage.ts";
import type { AccountScope } from "../../core/scope.ts";
import type { PresentationSource } from "./departures.ts";
import { ExamFlow, type AbsenceProbe, type FlowDeps, type LifecycleSource } from "./flow.ts";
import { purgeJournals, type EditorTokenStore, type JournalEntry, type JournalStore } from "./journal.ts";

/**
 * Production adapters for exams (docs/exams.md#wiring). Not imported by tests: everything here touches Expo or
 * React Native. `services.tsx` builds one `ExamServices` per process and registers its account cleanup.
 */

export type ExamTarget = Readonly<{ scope: AccountScope; academyId: string; examId: string }>;

export type ExamServices = Readonly<{
  service: ExamsService;
  /** One flow per open exam screen; `dispose()` it when the screen closes. */
  createFlow(target: ExamTarget, extra?: Pick<FlowDeps, "attachments">): ExamFlow;
  /** Registers another presentation registry (the exam uploads picker). Returns an unregister function. */
  addPresentationSource(source: PresentationSource): () => void;
  /** Sign-out or account change: removes every pending journal entry and editor token on this device. */
  clearDevice(): Promise<void>;
}>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Pending answers as one JSON file per account and attempt in app-private storage (`exam-journal/`). Never
 * shared with other apps; removed on finalization, sign-out and account change.
 */
export function fileJournal(): JournalStore {
  const directory = () => {
    const dir = new Directory(Paths.document, "exam-journal");
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    return dir;
  };
  const name = (key: string) => {
    const [accountId, attemptId] = key.split(":");
    if (!accountId || !attemptId || !UUID.test(accountId) || !UUID.test(attemptId)) throw new Error("Invalid journal key");
    return `${accountId}_${attemptId}.json`;
  };
  return {
    async get(key) {
      const file = new File(directory(), name(key));
      if (!file.exists) return undefined;
      try {
        return JSON.parse(await file.text()) as unknown;
      } catch {
        return { corrupt: true };
      }
    },
    async put(key, value: JournalEntry) {
      const file = new File(directory(), name(key));
      if (!file.exists) file.create({ intermediates: true });
      await file.write(JSON.stringify(value));
    },
    async delete(key) {
      const file = new File(directory(), name(key));
      if (file.exists) file.delete();
    },
    async keys() {
      return directory()
        .list()
        .filter((entry): entry is File => entry instanceof File)
        .map((file) => /^([0-9a-f-]{36})_([0-9a-f-]{36})\.json$/i.exec(file.name))
        .filter((match): match is RegExpExecArray => match !== null)
        .map((match) => `${match[1]}:${match[2]}`);
    },
  };
}

const TOKEN_INDEX = "edra.exam.tokens";

/** Editor claim tokens in the platform secure store, with an index so sign-out can remove them all. */
export function secureEditorTokens(items: SecureItems): EditorTokenStore {
  const key = (accountId: string, examId: string) => {
    if (!UUID.test(accountId) || !UUID.test(examId)) throw new Error("Invalid token key");
    return `edra.exam.token.${accountId}.${examId}`;
  };
  const index = async (): Promise<string[]> => {
    try {
      const raw = await items.getItemAsync(TOKEN_INDEX);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string" && x.startsWith("edra.exam.token.")) : [];
    } catch {
      return [];
    }
  };
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => {});
    return run;
  };
  return {
    get: async (accountId, examId) => {
      const value = await items.getItemAsync(key(accountId, examId));
      return value && /^[0-9a-f]{64}$/.test(value) ? value : null;
    },
    set: (accountId, examId, token) => serial(async () => {
      const k = key(accountId, examId);
      const keys = await index();
      if (!keys.includes(k)) await items.setItemAsync(TOKEN_INDEX, JSON.stringify([...keys, k]));
      await items.setItemAsync(k, token);
    }),
    delete: (accountId, examId) => serial(async () => {
      const k = key(accountId, examId);
      await items.deleteItemAsync(k);
      const keys = await index();
      if (keys.includes(k)) await items.setItemAsync(TOKEN_INDEX, JSON.stringify(keys.filter((x) => x !== k)));
    }),
    clear: () => serial(async () => {
      for (const k of await index()) await items.deleteItemAsync(k);
      await items.deleteItemAsync(TOKEN_INDEX);
    }),
  };
}

export const appStateLifecycle: LifecycleSource = {
  subscribe(listener) {
    const subscription = AppState.addEventListener("change", (state) => listener(state));
    return () => subscription.remove();
  },
};

/** Native observations; without the module (an older client) nothing is exempted by them. */
export const nativeAbsence: AbsenceProbe | undefined = EdraExamLifecycle
  ? { begin: () => EdraExamLifecycle!.beginAbsence(), end: () => EdraExamLifecycle!.endAbsence() }
  : undefined;

export const nativeKeepAwake = (on: boolean) => {
  try { EdraExamLifecycle?.setKeepAwake(on); } catch { /* Best effort. */ }
};

export function createExamServices(service: ExamsService, items: SecureItems): ExamServices {
  const journal = fileJournal();
  const tokens = secureEditorTokens(items);
  const sources = new Set<PresentationSource>();
  const presentations: PresentationSource = { covers: (at) => [...sources].some((source) => source.covers(at)) };
  return Object.freeze({
    service,
    createFlow: (target: ExamTarget, extra?: Pick<FlowDeps, "attachments">) => new ExamFlow({
      service,
      call: target,
      journal,
      tokens,
      lifecycle: appStateLifecycle,
      absence: nativeAbsence,
      presentations: [presentations],
      keepAwake: nativeKeepAwake,
      attachments: extra?.attachments,
    }),
    addPresentationSource(source: PresentationSource) {
      sources.add(source);
      return () => void sources.delete(source);
    },
    async clearDevice() {
      await Promise.allSettled([purgeJournals(journal, null), tokens.clear()]);
    },
  });
}
