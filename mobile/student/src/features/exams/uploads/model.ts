import { ApiError } from "../../../api/client.ts";
import type { ExamCall } from "../../../api/exams.ts";
import {
  EXAM_UPLOAD_MAX_BYTES, EXAM_UPLOAD_MAX_FILES, EXAM_UPLOAD_TYPES, type ExamUploadFence, type ExamUploadFile, type ExamUploadsService,
  type LocalUploadFile,
} from "../../../api/examUploads.ts";
import { Model } from "../../../core/model.ts";

/**
 * Exam Written Work uploads for one attempt. Pure (no React Native), so it is tested without a device.
 *
 * - Files belong to a Written Work part and add to its text answers. The server is the authority: `refresh()` loads
 *   every live file; a server `pending` file with no local upload is an incomplete upload the student removes or
 *   adds again.
 * - Local files upload one at a time: register (key kept for retries) -> PUT to the signed URL -> finish. A retry of
 *   a failed step re-registers with the same key, which returns the same file and a fresh URL.
 * - `editor_lost` and `finalized` stop the queue and are reported once through `onFence`; the session owns recovery.
 * - Implements the session's `ExamAttachmentsPort`: submission waits for `flush()`, and the server refuses an
 *   explicit submission while any upload is pending.
 */

export type UploadFailureCode =
  | "validation" | "forbidden" | "not_found" | "student_link_unavailable" | "content_unavailable" | "year_unavailable" | "not_open"
  | "not_eligible" | "unknown_question" | "editor_lost" | "finalized" | "file_limit" | "file_unavailable" | "unsupported_file"
  | "idempotency_conflict" | "throttled" | "unavailable" | "cancelled";

const REASONS = new Set<UploadFailureCode>([
  "validation", "not_found", "student_link_unavailable", "content_unavailable", "year_unavailable", "not_open", "not_eligible", "unknown_question",
  "editor_lost", "finalized", "file_limit", "file_unavailable", "unsupported_file", "idempotency_conflict", "throttled", "unavailable",
]);

export const UPLOAD_MESSAGES: Record<UploadFailureCode, string> = {
  validation: "This file can’t be uploaded.",
  forbidden: "Sign in again to continue.",
  not_found: "This exam isn’t available.",
  student_link_unavailable: "Your exams in this academy aren’t available right now.",
  content_unavailable: "This exam isn’t available.",
  year_unavailable: "This academic year has closed.",
  not_open: "This exam isn’t open.",
  not_eligible: "This exam isn’t assigned to you.",
  unknown_question: "This part no longer accepts files.",
  editor_lost: "This exam is open somewhere else.",
  finalized: "This exam has ended.",
  file_limit: "This part already has 20 files.",
  file_unavailable: "Upload incomplete. Try again.",
  unsupported_file: "Upload a PDF, JPEG, PNG, WebP or HEIC file.",
  idempotency_conflict: "This upload couldn’t be started. Try again.",
  throttled: "Too many requests. Wait a moment and try again.",
  unavailable: "Couldn’t upload. Check your connection and try again.",
  cancelled: "Upload cancelled.",
};

/** Maps a transport error to an upload failure code. */
export function uploadFailure(error: unknown): UploadFailureCode {
  if (!(error instanceof ApiError)) return "unavailable";
  if (error.kind === "cancelled") return "cancelled";
  if (error.kind === "unauthenticated") return "forbidden";
  if (error.kind !== "rejected" && error.kind !== "forbidden") return "unavailable";
  const failure = error.failure;
  if (!failure) return error.kind === "forbidden" ? "forbidden" : "unavailable";
  const details = failure.details && typeof failure.details === "object" ? (failure.details as Record<string, unknown>) : null;
  const reason = typeof details?.reason === "string" ? details.reason : null;
  if (failure.code === "EXAM_REFUSED" && reason && REASONS.has(reason as UploadFailureCode)) return reason as UploadFailureCode;
  if (failure.code === "IDEMPOTENCY_CONFLICT") return "idempotency_conflict";
  if (failure.code === "THROTTLED" || failure.status === 429) return "throttled";
  if (failure.code === "LEARNING_UNAVAILABLE") return "student_link_unavailable";
  if (failure.status === 404) return "not_found";
  if (failure.status === 400) return "validation";
  if (failure.status === 401 || failure.status === 403) return "forbidden";
  return "unavailable";
}

/** Failures a Retry can fix. `editor_lost` is retryable once a live editor is back (after `refresh`). */
const RETRYABLE = new Set<UploadFailureCode>(["unavailable", "throttled", "file_unavailable", "idempotency_conflict", "cancelled", "editor_lost", "forbidden"]);

export type UploadRowStatus = "attached" | "incomplete" | "queued" | "uploading" | "checking" | "failed" | "removing";
export type UploadRow = Readonly<{
  /** Server file id, or a local id before registration. */
  id: string;
  partId: string;
  name: string;
  size: number;
  status: UploadRowStatus;
  /** Retry is meaningful (the same file can be sent again). */
  retryable: boolean;
  problem: string | null;
}>;

/** Thrown by `attach` when the file is refused before upload; `message` is the student-facing reason. */
export class AttachRefused extends Error {
  readonly code: UploadFailureCode;
  constructor(code: UploadFailureCode) {
    super(UPLOAD_MESSAGES[code]);
    this.code = code;
  }
}

/** Thrown by `attach` when the upload failed after it was queued; the row already shows the reason and Retry. */
export class AttachFailed extends Error {}

type Waiter = { resolve: () => void; reject: (error: Error) => void };

type Local = {
  localId: string;
  partId: string;
  file: LocalUploadFile;
  /** "scan": a PDF made from this device's scanned pages; `pages` are the page URIs it was made from. */
  source: "scan" | "file";
  pages: readonly string[];
  waiter: Waiter | null;
  /** The bytes reached the signed URL; a retry goes straight to finish (the one-time URL cannot be reused). */
  uploaded: boolean;
  key: string;
  fileId: string | null;
  status: "queued" | "uploading" | "checking" | "failed";
  problem: UploadFailureCode | null;
};

export type UploadsDeps = {
  service: ExamUploadsService;
  call: ExamCall;
  /** The current editor fence, or null while there is none (loading, lost, finished). */
  fence: () => ExamUploadFence | null;
  /** Reported once per stop: the session reclaims (`editor_lost`) or shows the terminal state (`finalized`). */
  onFence?: (code: "editor_lost" | "finalized" | "forbidden") => void;
};

export class ExamUploads extends Model {
  private readonly deps: UploadsDeps;
  private server: ExamUploadFile[] = [];
  private locals: Local[] = [];
  private removing = new Set<string>();
  private running: Promise<void> | null = null;
  private controller: AbortController | null = null;
  private stopped: UploadFailureCode | null = null;
  private nextLocal = 1;
  /** Server changes made while a `refresh` list was in flight; applied over its (possibly older) result. */
  private edits: Map<string, ExamUploadFile | null> | null = null;
  /** Scanned pages not yet attached, per part. Kept by the model so they survive panel remounts and navigation. */
  private scans: Record<string, readonly string[]> = {};
  private scansAccepted: Record<string, number> = {};
  loaded = false;
  loadError: UploadFailureCode | null = null;

  get refreshing() {
    return this.edits !== null;
  }

  private get terminal() {
    return this.stopped === "finalized" || this.stopped === "cancelled";
  }

  constructor(deps: UploadsDeps) {
    super();
    this.deps = deps;
  }

  /** Live files (attached, incomplete or uploading) of a part, server first then local in add order. */
  rows(partId: string): UploadRow[] {
    const uploading = new Set(this.locals.map((l) => l.fileId).filter(Boolean));
    const server: UploadRow[] = this.server
      .filter((f) => f.partId === partId && !uploading.has(f.id))
      .map((f) => ({
        id: f.id, partId, name: f.name, size: f.size, retryable: false, problem: null,
        status: this.removing.has(f.id) ? "removing" : f.state === "complete" ? "attached" : "incomplete",
      }));
    const local: UploadRow[] = this.locals
      .filter((l) => l.partId === partId)
      .map((l) => ({
        id: l.localId, partId, name: l.file.name, size: l.file.size,
        status: this.removing.has(l.localId) ? "removing" : l.status,
        retryable: this.retryable(l),
        problem: l.problem ? UPLOAD_MESSAGES[l.problem] : null,
      }));
    return [...server, ...local];
  }

  /** Live files counted against the part's 20-file limit. */
  count(partId: string) {
    return this.rows(partId).length;
  }

  full(partId: string) {
    return this.count(partId) >= EXAM_UPLOAD_MAX_FILES;
  }

  private retryable(local: Local) {
    return local.status === "failed" && !!local.problem && RETRYABLE.has(local.problem) && !this.stopped;
  }

  /** A local file still meant to attach: queued, in flight or failed for a reason a Retry can fix. */
  private unfinished(local: Local) {
    return local.status !== "failed" || (!!local.problem && RETRYABLE.has(local.problem));
  }

  /**
   * Uploads that would not be submitted as they stand: unfinished local files and incomplete server files. Files the
   * server refused (wrong content, limit) are notices on their rows, not pending work. Submission waits on 0.
   */
  pendingCount(): number {
    const tracked = new Set(this.locals.map((l) => l.fileId).filter(Boolean));
    return this.locals.filter((l) => this.unfinished(l)).length + this.server.filter((f) => f.state === "pending" && !tracked.has(f.id)).length;
  }

  /** Waits for queued uploads; true when nothing is left pending (incomplete or failed files need the student). */
  async flush(): Promise<boolean> {
    await this.running;
    return this.pendingCount() === 0;
  }

  /**
   * Loads the server's live files and reconciles local work with them. Call on mount, resume and after editor
   * recovery. A local file the server already attached (its finish response was lost) completes; one the server no
   * longer has registers afresh on Retry. Changes made while the list was in flight win over its result. After a
   * successful load a stop for a lost editor is lifted and queued files continue; a finalized attempt stays stopped.
   */
  async refresh(): Promise<void> {
    const fence = this.deps.fence();
    if (!fence || this.terminal) return;
    const edits = new Map<string, ExamUploadFile | null>();
    this.edits = edits;
    this.loadError = null;
    this.changed();
    try {
      const listed = await this.deps.service.list(this.deps.call, fence);
      if (this.edits !== edits || this.terminal) return;
      const byId = new Map(listed.map((f) => [f.id, f] as const));
      for (const [id, file] of edits) {
        if (file) byId.set(id, file);
        else byId.delete(id);
      }
      this.server = [...byId.values()];
      this.loaded = true;
      this.loadError = null;
      this.stopped = null;
      this.reconcile();
    } catch (error) {
      const code = uploadFailure(error);
      if (this.edits === edits) {
        this.loadError = code;
        if (code !== "cancelled") this.fenceStop(code);
      }
    } finally {
      if (this.edits === edits) this.edits = null;
    }
    this.changed();
    this.pump();
  }

  /** Applies the server's view to local files that are not in flight. */
  private reconcile() {
    for (const local of [...this.locals]) {
      if (!local.fileId || local.status === "uploading" || local.status === "checking") continue;
      const file = this.server.find((f) => f.id === local.fileId);
      if (file?.state === "complete") this.accepted(local, file);
      else if (!file) {
        // Removed, cleaned up or never stored: a Retry registers a new file.
        local.key = this.deps.service.newKey();
        local.fileId = null;
        local.uploaded = false;
      }
    }
    // Work interrupted by the stop continues on its own; other failures wait for Retry.
    for (const local of this.locals) {
      if (local.status === "failed" && local.problem === "cancelled") {
        local.status = "queued";
        local.problem = null;
      }
    }
  }

  /** Records a server change, also for an in-flight `refresh`. */
  private serverSet(file: ExamUploadFile) {
    this.server = [...this.server.filter((f) => f.id !== file.id), file];
    this.edits?.set(file.id, file);
  }

  private serverDelete(id: string) {
    this.server = this.server.filter((f) => f.id !== id);
    this.edits?.set(id, null);
  }

  /** A local file the server attached: leave the queue, clear a scan's own pages and settle its waiter. */
  private accepted(local: Local, file: ExamUploadFile) {
    this.serverSet(file);
    this.locals = this.locals.filter((l) => l !== local);
    if (local.source === "scan") {
      const attached = new Set(local.pages);
      this.scans = { ...this.scans, [local.partId]: this.pages(local.partId).filter((page) => !attached.has(page)) };
      this.scansAccepted = { ...this.scansAccepted, [local.partId]: this.acceptedScans(local.partId) + 1 };
    }
    local.waiter?.resolve();
    local.waiter = null;
  }

  /** Unattached scanned pages of a part. */
  pages(partId: string): string[] {
    return [...(this.scans[partId] ?? [])];
  }

  setPages(partId: string, update: (pages: string[]) => string[]) {
    this.scans = { ...this.scans, [partId]: update(this.pages(partId)) };
    this.changed();
  }

  /** Scans attached for a part (with `source: "scan"`), including after Retry; changes on every accepted scan. */
  acceptedScans(partId: string) {
    return this.scansAccepted[partId] ?? 0;
  }

  /**
   * Queues a file and resolves once the server attached it. Throws `AttachRefused` for a local refusal and
   * `AttachFailed` when the upload failed (the row keeps the reason and Retry). A scan's pages leave the part only
   * when that scan is attached, also when that happens later through Retry.
   */
  attach(partId: string, file: LocalUploadFile, source: "scan" | "file" = "file"): Promise<void> {
    const pages = source === "scan" ? this.pages(partId) : [];
    return new Promise<void>((resolve, reject) => {
      const problem = this.add(partId, file, source, pages, { resolve, reject });
      if (problem) reject(new AttachRefused(problem));
    });
  }

  /** Checks and queues a picked or scanned file. Returns the problem when it is refused locally. */
  add(partId: string, file: LocalUploadFile, source: "scan" | "file" = "file", pages: readonly string[] = [], waiter: Waiter | null = null): UploadFailureCode | null {
    if (this.stopped) return this.stopped;
    if (!(EXAM_UPLOAD_TYPES as readonly string[]).includes(file.mime)) return "unsupported_file";
    if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > EXAM_UPLOAD_MAX_BYTES) return "validation";
    if (this.full(partId)) return "file_limit";
    this.locals.push({
      localId: `local-${this.nextLocal++}`, partId, file, source, pages, waiter, uploaded: false, key: this.deps.service.newKey(), fileId: null, status: "queued",
      problem: null,
    });
    this.changed();
    this.pump();
    return null;
  }

  /** Sends a failed local file again with its original key. */
  retry(id: string) {
    const local = this.locals.find((l) => l.localId === id);
    if (!local || !this.retryable(local)) return;
    local.status = "queued";
    local.problem = null;
    this.changed();
    this.pump();
  }

  /** Removes a row: a local file before registration is dropped; anything the server knows is removed there. */
  async remove(id: string): Promise<UploadFailureCode | null> {
    const local = this.locals.find((l) => l.localId === id);
    if (local && (local.status === "uploading" || local.status === "checking")) return null;
    const fileId = local ? local.fileId : id;
    if (!fileId) {
      local?.waiter?.reject(new AttachFailed());
      this.locals = this.locals.filter((l) => l !== local);
      this.changed();
      return null;
    }
    const fence = this.deps.fence();
    if (!fence) return "editor_lost";
    this.removing.add(id);
    this.changed();
    try {
      await this.deps.service.remove(this.deps.call, fence, fileId);
      this.serverDelete(fileId);
      local?.waiter?.reject(new AttachFailed());
      this.locals = this.locals.filter((l) => l !== local);
      return null;
    } catch (error) {
      const code = uploadFailure(error);
      this.fenceStop(code);
      return code;
    } finally {
      this.removing.delete(id);
      this.changed();
    }
  }

  /** Stops in-flight work (the screen closed, the attempt ended or the account changed). */
  dispose() {
    this.stopped = this.stopped ?? "cancelled";
    this.controller?.abort();
    for (const local of this.locals) {
      local.waiter?.reject(new AttachFailed());
      local.waiter = null;
    }
  }

  private fenceStop(code: UploadFailureCode) {
    if (code !== "editor_lost" && code !== "finalized" && code !== "forbidden") return;
    if (this.stopped === code) return;
    this.stopped = code;
    this.controller?.abort();
    this.deps.onFence?.(code);
  }

  private pump() {
    if (this.running || this.stopped || !this.locals.some((l) => l.status === "queued")) return;
    const run = (async () => {
      // Start asynchronously so `running` is set before the loop can finish and clear it.
      await Promise.resolve();
      try {
        for (;;) {
          const next = this.locals.find((l) => l.status === "queued");
          if (!next || this.stopped) return;
          await this.send(next);
        }
      } finally {
        this.running = null;
      }
    })();
    this.running = run;
  }

  private async send(local: Local) {
    const fence = this.deps.fence();
    if (!fence) {
      local.status = "failed";
      local.problem = "editor_lost";
      local.waiter?.reject(new AttachFailed());
      local.waiter = null;
      this.changed();
      return;
    }
    const { service, call } = this.deps;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    try {
      if (!local.uploaded || !local.fileId) {
        local.status = "uploading";
        this.changed();
        const registered = await service.register(call, fence, {
          key: local.key, partId: local.partId, name: local.file.name, mime: local.file.mime, size: local.file.size,
        });
        local.fileId = registered.fileId;
        await service.upload(registered.url, local.file, signal);
        local.uploaded = true;
      }
      local.status = "checking";
      this.changed();
      const file = await service.finish(call, fence, local.fileId);
      this.accepted(local, file);
    } catch (error) {
      const code = signal.aborted ? "cancelled" : error instanceof ApiError ? uploadFailure(error) : "unavailable";
      if (code === "unsupported_file") {
        // The server removed the file; keep the row so the student sees why, without a retry.
        local.fileId = null;
        local.uploaded = false;
      } else if (code === "file_unavailable" || code === "idempotency_conflict") {
        // The registration can no longer be finished: a retry starts a new one.
        local.key = service.newKey();
        local.fileId = null;
        local.uploaded = false;
      }
      local.status = "failed";
      local.problem = code;
      // The capture screen stops waiting; a later Retry still attaches (and clears a scan's pages) through the model.
      local.waiter?.reject(new AttachFailed());
      local.waiter = null;
      this.fenceStop(code);
    } finally {
      this.controller = null;
      this.changed();
    }
  }
}
