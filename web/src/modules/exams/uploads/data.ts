import "@tanstack/react-start/server-only";

import { publicEnv } from "@/lib/env/public";

import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { FileThumbnail } from "@/components/shared/assessment/files";
import { signThumbnails } from "@/lib/storage-thumbnails";

import { cookieAuthority, type Authority, type Db } from "@/lib/supabase/authority";
import type { Database, Json } from "@/lib/supabase/database.types";
import { academyMember } from "@/lib/supabase/membership";
import { detectWorkFile, sameWorkFileType, WORK_FILE_MAX_BYTES } from "@/modules/assignments/work-files.server";
import {
  EXAM_UPLOAD_ERROR_CODES, EXAM_UPLOAD_TYPES, examUploadFailure, type ExamReceivedFile, type ExamUploadErrorCode, type ExamUploadFailure,
  type ExamUploadFile, type ExamUploadResult,
} from "./types";

/**
 * Exam Written Work uploads for the cookie portal and the native bearer API (which passes its verified `authority`).
 * Each student command runs as the caller; the database resolves the connected record, settles due work and fences
 * the attempt, deadline and editor claim. Bytes go straight to a signed one-time Storage URL; the server then reads
 * them back, checks their real type and size, attests their digest and only then lets the fenced finish attach them.
 * Storage paths and the service credential never leave the server.
 */

export const EXAM_WORK_BUCKET = "assignment-work";
export const EXAM_RECEIVED_FILE_URL_SECONDS = 60;
const PREVIEWABLE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
type DatabaseError = { code?: string; message?: string; details?: string };

/** Server-only Storage credential: clients have no Storage grants on the work bucket. */
export function examUploadStorage() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const CODES = new Set<string>(EXAM_UPLOAD_ERROR_CODES);
export function examUploadFailureFromDatabase(error: DatabaseError): ExamUploadFailure {
  if (error.code !== "P0001" || !error.message || !CODES.has(error.message)) return examUploadFailure("unavailable");
  if (error.message === "throttled") {
    const seconds = Number.parseInt(error.details ?? "", 10);
    return examUploadFailure("throttled", Number.isFinite(seconds) && seconds > 0 ? seconds : 60);
  }
  return examUploadFailure(error.message as ExamUploadErrorCode);
}

const guid = z.guid();
const editor = z.object({ academyId: guid, examId: guid, token: z.string().regex(/^[0-9a-f]{64}$/), generation: z.number().int().positive() });
const registerInput = editor.extend({
  key: guid, partId: guid, name: z.string().trim().min(1).max(250), mime: z.enum(EXAM_UPLOAD_TYPES), size: z.number().int().min(1).max(WORK_FILE_MAX_BYTES),
}).strict();
const targetInput = editor.extend({ fileId: guid }).strict();

const fileRow = z.object({
  id: guid, part_id: guid, name: z.string(), mime: z.enum(EXAM_UPLOAD_TYPES), size: z.number().int(), state: z.enum(["pending", "complete"]),
  created_at: z.string(),
}).transform((f): ExamUploadFile => ({ id: f.id, partId: f.part_id, name: f.name, mime: f.mime, size: f.size, state: f.state, createdAt: f.created_at }));
const fenced = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("finalized") }),
  z.object({ outcome: z.literal("editor_lost"), reason: z.string() }),
  z.object({ outcome: z.literal("ok") }).passthrough(),
]);

type Command =
  | ({ operation: "list" } & z.infer<typeof editor>)
  | ({ operation: "register" } & z.infer<typeof registerInput>)
  | ({ operation: "finish" | "remove" } & z.infer<typeof targetInput>);

/** One fenced database command; finalized and lost-editor outcomes become their refusal codes. */
async function command(db: Db, input: Command): Promise<ExamUploadResult<Record<string, unknown>>> {
  const { academyId, examId, ...rest } = input;
  const { data, error } = await db.rpc("exam_upload_command", { p_academy_id: academyId, p_exam_id: examId, p_input: rest as unknown as Json });
  if (error) return examUploadFailureFromDatabase(error);
  const outcome = fenced.parse(data);
  if (outcome.outcome === "finalized") return examUploadFailure("finalized");
  if (outcome.outcome === "editor_lost") return examUploadFailure("editor_lost");
  return { ok: true, data: outcome };
}

async function run<T>(authority: Authority | undefined, work: (caller: Authority) => Promise<ExamUploadResult<T>>): Promise<ExamUploadResult<T>> {
  const caller = authority ?? await cookieAuthority();
  if (!caller) return examUploadFailure("forbidden");
  try {
    return await work(caller);
  } catch {
    return examUploadFailure("unavailable");
  }
}

const thumbnailsInput = editor.extend({ fileIds: z.array(guid).min(1).max(20) }).strict();
const storedRow = z.object({ id: guid, mime: z.string(), state: z.enum(["pending", "complete"]), path: z.string() });

/**
 * Student: short-lived preview URLs for the caller's own attached photos. The fenced list command
 * reauthorizes the attempt and editor claim; paths never leave the server.
 */
export async function signExamThumbnails(value: unknown, authority?: Authority): Promise<ExamUploadResult<Record<string, FileThumbnail>>> {
  const parsed = thumbnailsInput.safeParse(value);
  if (!parsed.success) return examUploadFailure("validation");
  const { fileIds, ...claim } = parsed.data;
  return run(authority, async (caller) => {
    const result = await command(caller.db, { operation: "list", ...claim });
    if (!result.ok) return result;
    const wanted = new Set(fileIds);
    const files = z.array(storedRow).parse(result.data.files).filter((file) => wanted.has(file.id) && file.state === "complete");
    if (files.length === 0) return { ok: true, data: {} };
    const admin = examUploadStorage();
    if (!admin) return examUploadFailure("unavailable");
    return { ok: true, data: await signThumbnails(admin, EXAM_WORK_BUCKET, files, EXAM_RECEIVED_FILE_URL_SECONDS) };
  });
}

/** Every live file of the caller's active attempt, ordered by creation. */
export async function listExamUploads(value: unknown, authority?: Authority): Promise<ExamUploadResult<{ files: ExamUploadFile[] }>> {
  const parsed = editor.strict().safeParse(value);
  if (!parsed.success) return examUploadFailure("validation");
  return run(authority, async (caller) => {
    const result = await command(caller.db, { operation: "list", ...parsed.data });
    return result.ok ? { ok: true, data: { files: z.array(fileRow).parse(result.data.files) } } : result;
  });
}

/** Registers a pending file (an exact retry returns the same one) and signs a one-time upload URL for its fresh object. */
export async function startExamUpload(value: unknown, authority?: Authority): Promise<ExamUploadResult<{ fileId: string; url: string }>> {
  const parsed = registerInput.safeParse(value);
  if (!parsed.success) return examUploadFailure("validation");
  const admin = examUploadStorage();
  if (!admin) return examUploadFailure("unavailable");
  return run(authority, async (caller) => {
    const result = await command(caller.db, { operation: "register", ...parsed.data });
    if (!result.ok) return result;
    const registered = z.object({ file_id: guid, path: z.string().min(1) }).parse(result.data);
    const signed = await admin.storage.from(EXAM_WORK_BUCKET).createSignedUploadUrl(registered.path);
    if (signed.error || !signed.data) return examUploadFailure("unavailable");
    return { ok: true, data: { fileId: registered.file_id, url: signed.data.signedUrl } };
  });
}

/**
 * Accepts uploaded bytes. The file's path is resolved on the server from the caller's own attempt; the bytes must
 * match the registered size and real type before their digest is attested and the fenced finish attaches them.
 * Rejected bytes are removed from the attempt and deleted. Finishing an attached file returns it unchanged.
 */
export async function finishExamUpload(value: unknown, authority?: Authority): Promise<ExamUploadResult<{ file: ExamUploadFile }>> {
  const parsed = targetInput.safeParse(value);
  if (!parsed.success) return examUploadFailure("validation");
  const admin = examUploadStorage();
  if (!admin) return examUploadFailure("unavailable");
  const input = parsed.data;
  return run(authority, async (caller) => {
    const path = await pendingPath(caller.db, input);
    if (!path.ok) return path;
    if (path.data) {
      const download = await admin.storage.from(EXAM_WORK_BUCKET).download(path.data.path);
      if (download.error || !download.data) return examUploadFailure("file_unavailable");
      const bytes = new Uint8Array(await download.data.arrayBuffer());
      const type = bytes.length === path.data.size && bytes.length <= WORK_FILE_MAX_BYTES ? await detectWorkFile(bytes) : null;
      if (!type || !sameWorkFileType(type, path.data.mime)) {
        // Best effort: an unremoved pending file never attaches and is cleaned up later.
        await command(caller.db, { ...input, operation: "remove" }).catch(() => null);
        await cleanupExamUploads(input.academyId, input.examId, caller);
        return examUploadFailure("unsupported_file");
      }
      const digest = createHash("sha256").update(bytes).digest("hex");
      const attested = await admin.rpc("attest_exam_upload", { p_file_id: input.fileId, p_sha256: digest, p_size: path.data.size, p_mime: path.data.mime });
      if (attested.error) return examUploadFailureFromDatabase(attested.error);
    }
    const result = await command(caller.db, { ...input, operation: "finish" });
    return result.ok ? { ok: true, data: { file: fileRow.parse(result.data.file) } } : result;
  });
}

/**
 * The storage location of the caller's pending file, from a fenced list that proves the file belongs to the
 * caller's active attempt and current editor. Null when it is already attached. Paths never leave the server.
 */
async function pendingPath(db: Db, input: z.infer<typeof targetInput>): Promise<ExamUploadResult<{ path: string; size: number; mime: string } | null>> {
  const listed = await command(db, { ...input, operation: "list" });
  if (!listed.ok) return listed;
  const rows = z.array(z.object({ id: guid, path: z.string().min(1) }).passthrough()).parse(listed.data.files);
  const row = rows.find((entry) => entry.id === input.fileId);
  if (!row) return examUploadFailure("file_unavailable");
  const file = fileRow.parse(row);
  return { ok: true, data: file.state === "complete" ? null : { path: row.path, size: file.size, mime: file.mime } };
}

/** Removes a pending or attached (not yet submitted) file of the caller's attempt, then deletes reserved objects. */
export async function removeExamUpload(value: unknown, authority?: Authority): Promise<ExamUploadResult<{ fileId: string }>> {
  const parsed = targetInput.safeParse(value);
  if (!parsed.success) return examUploadFailure("validation");
  return run(authority, async (caller) => {
    const result = await command(caller.db, { operation: "remove", ...parsed.data });
    if (!result.ok) return result;
    await cleanupExamUploads(parsed.data.academyId, parsed.data.examId, caller);
    return { ok: true, data: { fileId: parsed.data.fileId } };
  });
}

/** Deletes the caller's removed, abandoned and never-accepted draft objects in small reserved batches. Never accepted files. */
export async function cleanupExamUploads(academyId: string, examId: string, authority?: Authority) {
  const admin = examUploadStorage();
  const caller = authority ?? await cookieAuthority();
  if (!admin || !caller || !guid.safeParse(academyId).success || !guid.safeParse(examId).success) return;
  try {
    let completed: string[] = [];
    for (let round = 0; round < 3; round++) {
      const { data, error } = await caller.db.rpc("exam_upload_cleanup", { p_academy_id: academyId, p_exam_id: examId, p_completed: completed });
      if (error) return;
      const batch = z.array(z.object({ id: guid, path: z.string() })).parse(data).filter((entry) => !completed.includes(entry.id));
      if (batch.length === 0) {
        if (completed.length) await caller.db.rpc("exam_upload_cleanup", { p_academy_id: academyId, p_exam_id: examId, p_completed: completed });
        return;
      }
      const removed = await admin.storage.from(EXAM_WORK_BUCKET).remove(batch.map((entry) => entry.path));
      if (removed.error) return;
      completed = batch.map((entry) => entry.id);
    }
  } catch { /* Best effort: a later call retries reserved deletions. */ }
}

const receivedInput = z.object({ academyId: guid, examId: guid, recordId: guid }).strict();
const receivedRow = z.object({ id: guid, part_id: guid, name: z.string(), size: z.number().int(), mime: z.string() })
  .transform((f): ExamReceivedFile => ({ id: f.id, partId: f.part_id, name: f.name, size: f.size, mime: f.mime }));

/** Staff: the files frozen into a student's accepted online submission (none for paper work or no submission). */
export async function listExamReceivedFiles(value: unknown, authority?: Authority): Promise<ExamUploadResult<{ files: ExamReceivedFile[] }>> {
  const parsed = receivedInput.safeParse(value);
  if (!parsed.success) return examUploadFailure("validation");
  const caller = await academyMember(parsed.data.academyId, authority);
  if (!caller) return examUploadFailure("forbidden");
  try {
    const { data, error } = await caller.db.rpc("list_exam_received_files", {
      p_academy_id: parsed.data.academyId, p_exam_id: parsed.data.examId, p_record_id: parsed.data.recordId,
    });
    if (error) return examUploadFailureFromDatabase(error);
    return { ok: true, data: { files: z.array(receivedRow).parse(data) } };
  } catch {
    return examUploadFailure("unavailable");
  }
}

/** Staff: a 60-second private link to one accepted file; non-previewable types download under their name. */
export async function signExamReceivedFile(value: unknown, authority?: Authority): Promise<ExamUploadResult<{ url: string; name: string; mime: string; expiresAt: string }>> {
  const parsed = z.object({ academyId: guid, fileId: guid }).strict().safeParse(value);
  if (!parsed.success) return examUploadFailure("validation");
  const caller = await academyMember(parsed.data.academyId, authority);
  if (!caller) return examUploadFailure("forbidden");
  const admin = examUploadStorage();
  if (!admin) return examUploadFailure("unavailable");
  try {
    const { data, error } = await caller.db.rpc("authorize_exam_received_file", { p_academy_id: parsed.data.academyId, p_file_id: parsed.data.fileId });
    if (error) return examUploadFailureFromDatabase(error);
    const file = z.object({ path: z.string(), name: z.string(), mime: z.string() }).parse(data);
    const issuedAt = Date.now();
    const signed = await admin.storage.from(EXAM_WORK_BUCKET)
      .createSignedUrl(file.path, EXAM_RECEIVED_FILE_URL_SECONDS, PREVIEWABLE.has(file.mime) ? undefined : { download: file.name });
    if (signed.error || !signed.data) return examUploadFailure("unavailable");
    return { ok: true, data: { url: signed.data.signedUrl, name: file.name, mime: file.mime, expiresAt: new Date(issuedAt + EXAM_RECEIVED_FILE_URL_SECONDS * 1000).toISOString() } };
  } catch {
    return examUploadFailure("unavailable");
  }
}
