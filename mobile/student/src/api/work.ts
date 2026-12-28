import { apiPath, type ApiClient, type IdempotencyKey } from "./client.ts";
import { read, UUID } from "./publicClient.ts";
import type { AccountScope } from "../core/scope.ts";

export type Call = { scope: AccountScope; academyId: string; signal: AbortSignal };
export type Target = Call & { assignmentId: string };
export type LocalFile = { uri: string; name: string; mime: string; size: number };
export type Answers = Record<string, string | null>;
export type Command =
  | { operation: "claim"; token: string; transfer: boolean }
  | { operation: "read" | "renew"; token: string }
  | ({ token: string; generation: number; key: string } & (
      | { operation: "mode"; version: number; partId: string; mode: "files" | "text"; discard: boolean }
      | { operation: "save"; version: number; answers: Answers }
      | { operation: "submit"; version: number; scoringRevision: number }
      | { operation: "register"; partId: string; name: string; mime: string; size: number }
      | { operation: "finish" | "remove"; fileId: string }
    ));
function check(ok: unknown): asserts ok {
  if (!ok) throw new TypeError("Invalid work response");
}
const id = (v: unknown) => read.string(v, UUID);
const text = (v: unknown) => read.string(v);
const bool = (v: unknown) => {
  check(typeof v === "boolean");
  return v;
};
const int = (v: unknown, min = 0) => {
  check(typeof v === "number" && Number.isSafeInteger(v) && v >= min);
  return v;
};
const time = (v: unknown) => (v === null ? null : read.time(v));
function rows<T>(v: unknown, decode: (r: Record<string, unknown>) => T) {
  check(Array.isArray(v));
  return v.map((x) => decode(read.object(x)));
}
function unique<T extends { id: string }>(xs: T[]) {
  check(new Set(xs.map((x) => x.id)).size === xs.length);
  return xs;
}
function https(v: unknown) {
  const url = read.string(v, /^https:\/\//);
  const parsed = new URL(url);
  check(!parsed.username && !parsed.password);
  return url;
}
function summary(r: Record<string, unknown>) {
  const receipt = r.receipt === null ? null : read.object(r.receipt),
    result = r.result === null ? null : read.object(r.result),
    lesson = r.lesson === null ? null : read.object(r.lesson);
  const blockedReason = r.blockedReason === null ? null : text(r.blockedReason);
  return {
    id: id(r.id),
    title: text(r.title),
    dueAt: time(r.dueAt),
    started: bool(r.started),
    required: bool(r.required),
    blockedReason,
    canEdit: bool(r.canEdit) && !receipt && !result && !blockedReason,
    lesson: lesson && {
      id: id(lesson.id),
      title: text(lesson.title),
      artwork:
        typeof lesson.artwork === "string"
          ? lesson.artwork
          : typeof lesson.artwork_id === "string"
            ? lesson.artwork_id
            : null,
      artworkColor:
        typeof lesson.artworkColor === "string"
          ? lesson.artworkColor
          : typeof lesson.artwork_color === "string"
            ? lesson.artwork_color
            : null,
    },
    receipt: receipt && { submittedAt: read.time(receipt.submittedAt), late: bool(receipt.late) },
    result: result && {
      total: text(result.total),
      maxScore: text(result.maxScore),
      feedback: text(result.feedback),
      publishedAt: read.time(result.publishedAt),
    },
  };
}
export function decodeDetail(value: unknown, expected: string) {
  const r = read.object(value);
  check(id(r.id) === expected);
  return {
    ...summary(r),
    instructions: text(r.instructions),
    answerVideos: rows(r.answerVideos, (x) => ({ id: id(x.id), title: text(x.title) })),
  };
}
export function decodeWork(value: unknown) {
  const r = read.object(value);
  return {
    assignments: unique(rows(r.assignments, summary)),
    exams: unique(
      rows(r.exams, (x) => ({
        id: id(x.examId),
        title: text(x.title),
        opensAt: time(x.opensAt),
        closesAt: time(x.closesAt),
        timeLimitMinutes: x.timeLimitMinutes === null ? null : int(x.timeLimitMinutes),
        action: read.oneOf(x.action, ["start", "resume", "submitted", "not_yet_open", "no_new_starts", "ineligible", "unavailable"] as const),
      })),
    ),
    hasMore: bool(r.hasMore),
  };
}
export function decodeEditor(value: unknown) {
  const r = read.object(value);
  const parts = unique(
    rows(r.parts, (p) => ({
      id: id(p.id),
      title: text(p.title),
      instructions: text(p.instructions),
      kind: read.oneOf(p.kind, ["online_questions", "answer_sheet", "file_upload"] as const),
      points: p.points == null ? null : text(p.points),
      mode: p.mode == null ? null : read.oneOf(p.mode, ["files", "text"] as const),
      responseMode: p.responseMode == null ? null : read.oneOf(p.responseMode, ["typed", "upload"] as const),
      questions: rows(p.questions, (q) => ({
        id: id(q.id),
        number: int(q.number, 1),
        prompt: text(q.prompt),
        points: q.points == null ? null : text(q.points),
        excluded: q.excluded == null ? false : bool(q.excluded),
        choices: unique(rows(q.choices, (c) => ({ id: id(c.id), position: int(c.position, 1), label: text(c.label) }))).sort(
          (a, b) => a.position - b.position,
        ),
      })),
    })),
  );
  for (const p of parts) {
    for (const q of p.questions) {
      if (q.excluded) {
        q.prompt = "";
        q.choices = [];
        q.points = null;
      } else if (p.kind === "answer_sheet") {
        q.prompt = "";
        for (const c of q.choices) c.label = "";
      }
    }
  }
  const questions = unique(parts.flatMap((p) => p.questions));
  const answers: Answers = {};
  const raw = read.object(r.answers);
  for (const q of questions) {
    const v = raw[q.id];
    if (v != null && !q.excluded) {
      check(typeof v === "string" && v.length <= 10000 && (!q.choices.length || q.choices.some((c) => c.id === v)));
      answers[q.id] = v;
    }
  }
  const files = unique(
    rows(r.files, (f) => ({
      id: id(f.id),
      partId: id(f.partId),
      name: text(f.name),
      size: int(f.size, 1),
      mime: text(f.mime),
      state: read.oneOf(f.state, ["pending", "complete"] as const),
    })),
  );
  check(parts.length && files.every((f) => parts.some((p) => p.id === f.partId)));
  return {
    parts,
    answers,
    files,
    recordId: id(r.recordId),
    generation: int(r.generation, 1),
    version: int(r.version),
    leaseUntil: read.time(r.leaseUntil),
    scoringRevision: int(r.scoringRevision, 1),
  };
}
export type WorkPage = ReturnType<typeof decodeWork>;
export type Assignment = ReturnType<typeof decodeDetail>;
export type Editor = ReturnType<typeof decodeEditor>;
export type Part = Editor["parts"][number];
export type Question = Part["questions"][number];
export type Reply =
  | Editor
  | Assignment
  | { busy: true }
  | { version: number; leaseUntil?: string }
  | { fileId: string; url: string }
  | { fileId: string; state: "removed" };
/** `expiresAt` is on this device's clock: the server-issued lifetime, timed from when the request was sent. */
export type QuestionImages = { expiresAt: string; urls: Record<string, string> };

export function needsImageRefresh(expiresAt: string, now = Date.now()) {
  return Date.parse(expiresAt) <= now + 5_000;
}

// Device clocks can be skewed, so never compare server times with Date.now(); only their difference is used.
export function decodeQuestionImages(value: unknown, imageIds: string[], sentAt = Date.now()): QuestionImages {
  const response = read.object(value);
  const lifetime = Date.parse(read.time(response.expiresAt)) - Date.parse(read.time(response.issuedAt));
  check(lifetime > 0 && lifetime <= 600_000);
  const urls = read.object(response.urls);
  return {
    expiresAt: new Date(sentAt + lifetime).toISOString(),
    urls: Object.fromEntries(imageIds.filter((key) => Object.hasOwn(urls, key)).map((key) => [id(key), https(urls[key])])),
  };
}

export interface WorkService {
  key(): string;
  list(call: Call, page: number): Promise<WorkPage>;
  detail(call: Target): Promise<Assignment>;
  command(call: Target, cmd: Command): Promise<Reply>;
  images(call: Target, token: string, imageIds: string[]): Promise<QuestionImages>;
  upload(url: string, file: LocalFile, signal: AbortSignal): Promise<void>;
}
const root = (c: Call) => apiPath("api", "v1", "student", "academies", id(c.academyId));
const path = (c: Target) => `${root(c)}/assignments/${id(c.assignmentId)}`;
export class ApiWorkService implements WorkService {
  private api: ApiClient;
  readonly upload: WorkService["upload"];
  constructor(api: ApiClient, upload: WorkService["upload"]) {
    this.api = api;
    this.upload = upload;
  }
  key() {
    return this.api.newIdempotencyKey();
  }
  list(c: Call, page: number) {
    return this.api.get(`${root(c)}/work`, { ...c, query: { page }, decode: decodeWork });
  }
  detail(c: Target) {
    return this.api.get(path(c), { ...c, decode: (v) => decodeDetail(v, c.assignmentId) });
  }
  command(c: Target, cmd: Command) {
    return this.api.post<Reply>(`${path(c)}/commands`, cmd, "key" in cmd ? (cmd.key as IdempotencyKey) : null, {
      ...c,
      decode: (value) => {
        const r = read.object(value);
        switch (cmd.operation) {
          case "claim":
            if (r.busy === true) return { busy: true };
            return decodeEditor(r);
          case "mode":
          case "read":
          case "finish":
            return decodeEditor(r);
          case "renew":
            return { version: int(r.version), leaseUntil: read.time(r.leaseUntil) };
          case "save":
            return { version: int(r.version) };
          case "register":
            return { fileId: id(r.fileId), url: https(r.url) };
          case "remove":
            check(r.fileId === cmd.fileId && r.state === "removed");
            return { fileId: cmd.fileId, state: "removed" };
          case "submit": {
            const detail = decodeDetail(r, c.assignmentId);
            check(detail.receipt);
            return detail;
          }
        }
      },
    });
  }
  images(c: Target, token: string, imageIds: string[]) {
    const sentAt = Date.now();
    return this.api.post(`${path(c)}/images`, { token, imageIds }, null, {
      ...c,
      decode: (value) => decodeQuestionImages(value, imageIds, sentAt),
    });
  }
}
