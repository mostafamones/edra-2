/** Exam Written Work upload contracts shared by the cookie actions, the bearer adapter and the web UI. */

export const EXAM_UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;
export type ExamUploadType = (typeof EXAM_UPLOAD_TYPES)[number];

/** A live file of the caller's attempt. `complete` is attached; removed files are never listed. */
export type ExamUploadFile = {
  id: string;
  partId: string;
  name: string;
  mime: ExamUploadType;
  size: number;
  state: "pending" | "complete";
  createdAt: string;
};

/** An accepted file as staff see it. */
export type ExamReceivedFile = { id: string; partId: string; name: string; size: number; mime: string };

export const EXAM_UPLOAD_ERROR_CODES = [
  "validation", "forbidden", "not_found", "student_link_unavailable", "content_unavailable", "year_unavailable", "not_open", "not_eligible",
  "unknown_question", "editor_lost", "finalized", "file_limit", "file_unavailable", "unsupported_file", "idempotency_conflict", "throttled",
  "unavailable",
] as const;
export type ExamUploadErrorCode = (typeof EXAM_UPLOAD_ERROR_CODES)[number];
export type ExamUploadFailure = { ok: false; code: ExamUploadErrorCode; message: string; retryAfter?: number };
export type ExamUploadResult<T> = { ok: true; data: T } | ExamUploadFailure;

/** The editor fence every student upload command carries: the token and claim generation from enter/claim. */
export type ExamUploadEditor = { academyId: string; examId: string; token: string; generation: number };
export type ExamUploadRegister = ExamUploadEditor & { key: string; partId: string; name: string; mime: string; size: number };
export type ExamUploadTarget = ExamUploadEditor & { fileId: string };

const MESSAGES: Record<ExamUploadErrorCode, string> = {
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
  file_unavailable: "This file isn’t available. Upload it again.",
  unsupported_file: "Upload a PDF, JPEG, PNG, WebP or HEIC file.",
  idempotency_conflict: "This upload couldn’t be started. Try again.",
  throttled: "Too many requests in a short time. Wait a moment and try again.",
  unavailable: "Could not reach the server. Check your connection and try again.",
};

export function examUploadFailure(code: ExamUploadErrorCode, retryAfter?: number): ExamUploadFailure {
  return { ok: false, code, message: MESSAGES[code], ...(retryAfter ? { retryAfter } : {}) };
}
