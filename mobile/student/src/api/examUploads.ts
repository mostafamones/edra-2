import { type ApiClient, type IdempotencyKey } from "./client.ts";
import { examPath, type ExamCall } from "./exams.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Exam Written Work uploads (web docs/api/student-exam-uploads.md). One endpoint,
 * `POST /api/v1/student/academies/{academyId}/exams/{examId}/uploads`, one operation per request, each fenced by the
 * current editor token and claim generation:
 *
 * - list -> `{ files }` (pending and attached files of the active attempt, all parts)
 * - register -> `{ fileId, url }`; PUT the bytes to `url` (a one-time Supabase Storage URL)
 * - finish -> `{ file }` (the server reads the bytes back, checks type and size, then attaches)
 * - remove -> `{ fileId }`
 *
 * Refusals are `EXAM_REFUSED` with `details.reason` (`editor_lost`, `finalized`, `file_limit`, `file_unavailable`,
 * `unsupported_file`, ...); `features/exams/uploads/model.ts` maps them with `uploadFailure`.
 */

export const EXAM_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
export const EXAM_UPLOAD_MAX_FILES = 20;
export const EXAM_UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;
export type ExamUploadType = (typeof EXAM_UPLOAD_TYPES)[number];

export type ExamUploadFile = Readonly<{
  id: string;
  partId: string;
  name: string;
  mime: ExamUploadType;
  size: number;
  /** `complete` is attached and will be submitted; `pending` was registered but not attached yet. */
  state: "pending" | "complete";
  createdAt: string;
}>;

export type ExamUploadFence = Readonly<{ token: string; generation: number }>;
export type LocalUploadFile = Readonly<{ uri: string; name: string; mime: string; size: number }>;

export type ExamUploadCommand =
  | Readonly<{ operation: "list" }>
  | Readonly<{ operation: "register"; key: string; partId: string; name: string; mime: string; size: number }>
  | Readonly<{ operation: "finish" | "remove"; fileId: string }>;

function check(ok: unknown): asserts ok {
  if (!ok) throw new TypeError("Invalid upload response");
}

export function decodeUploadFile(value: unknown): ExamUploadFile {
  const r = read.object(value);
  const size = r.size;
  check(typeof size === "number" && Number.isSafeInteger(size) && size >= 1 && size <= EXAM_UPLOAD_MAX_BYTES);
  return {
    id: read.string(r.id, UUID),
    partId: read.string(r.partId, UUID),
    name: read.string(r.name),
    mime: read.oneOf(r.mime, EXAM_UPLOAD_TYPES),
    size,
    state: read.oneOf(r.state, ["pending", "complete"] as const),
    createdAt: read.time(r.createdAt),
  };
}

export function decodeUploadFiles(value: unknown): ExamUploadFile[] {
  const r = read.object(value);
  check(Array.isArray(r.files));
  const files = r.files.map(decodeUploadFile);
  check(new Set(files.map((f) => f.id)).size === files.length);
  return files;
}

export function decodeRegistered(value: unknown, signedOrigin: string | null) {
  const r = read.object(value);
  const url = read.string(r.url, /^https:\/\//);
  const parsed = new URL(url);
  check(!parsed.username && !parsed.password && (signedOrigin === null || parsed.origin === signedOrigin));
  return { fileId: read.string(r.fileId, UUID), url };
}

export interface ExamUploadsService {
  list(call: ExamCall, fence: ExamUploadFence): Promise<ExamUploadFile[]>;
  register(call: ExamCall, fence: ExamUploadFence, input: { key: string; partId: string; name: string; mime: string; size: number }): Promise<{ fileId: string; url: string }>;
  /** PUTs the bytes to the signed URL. Throws on any failure. */
  upload(url: string, file: LocalUploadFile, signal: AbortSignal): Promise<void>;
  finish(call: ExamCall, fence: ExamUploadFence, fileId: string): Promise<ExamUploadFile>;
  remove(call: ExamCall, fence: ExamUploadFence, fileId: string): Promise<void>;
  /** A fresh register key. Reuse it, with the identical file, for every retry of that registration. */
  newKey(): string;
}

export class ApiExamUploadsService implements ExamUploadsService {
  private readonly api: ApiClient;
  readonly upload: ExamUploadsService["upload"];
  private readonly storageOrigin: string | null;

  /** `upload` is the app's signed-URL uploader (the same one assignment Written Work uses). */
  constructor(api: ApiClient, upload: ExamUploadsService["upload"], storageOrigin: string | null = null) {
    this.api = api;
    this.upload = upload;
    this.storageOrigin = storageOrigin;
  }

  newKey() {
    return this.api.newIdempotencyKey() as string;
  }

  private send<T>(call: ExamCall, fence: ExamUploadFence, command: ExamUploadCommand, decode: (value: unknown) => T) {
    const key = command.operation === "register" ? (command.key as IdempotencyKey) : null;
    return this.api.post(examPath(call, "uploads"), { ...command, token: fence.token, generation: fence.generation }, key, {
      scope: call.scope,
      signal: call.signal,
      decode,
    });
  }

  list(call: ExamCall, fence: ExamUploadFence) {
    return this.send(call, fence, { operation: "list" }, decodeUploadFiles);
  }

  register(call: ExamCall, fence: ExamUploadFence, input: { key: string; partId: string; name: string; mime: string; size: number }) {
    return this.send(call, fence, { operation: "register", ...input }, (v) => decodeRegistered(v, this.storageOrigin));
  }

  finish(call: ExamCall, fence: ExamUploadFence, fileId: string) {
    return this.send(call, fence, { operation: "finish", fileId }, (v) => {
      const file = decodeUploadFile(read.object(v).file);
      check(file.id === fileId && file.state === "complete");
      return file;
    });
  }

  async remove(call: ExamCall, fence: ExamUploadFence, fileId: string) {
    await this.send(call, fence, { operation: "remove", fileId }, (v) => check(read.object(v).fileId === fileId));
  }
}
