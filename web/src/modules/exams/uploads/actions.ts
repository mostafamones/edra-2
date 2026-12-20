import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { FileThumbnail } from "@/components/shared/assessment/files";

import {
  finishExamUpload as finishServer, listExamReceivedFiles as listReceivedServer, listExamUploads as listServer, removeExamUpload as removeServer,
  signExamReceivedFile as signReceivedServer, signExamThumbnails as thumbnailsServer, startExamUpload as startServer,
} from "./data";
import type {
  ExamReceivedFile, ExamUploadEditor, ExamUploadFile, ExamUploadRegister, ExamUploadResult, ExamUploadTarget,
} from "./types";

/**
 * Cookie web actions for exam Written Work uploads. Server functions are reachable by direct POST, so every
 * input is validated on the server and the database reauthorizes the caller, attempt, deadline and editor claim.
 */

const input = z.object({ value: z.unknown() });

const listFn = createServerFn({ method: "POST", strict: false }).validator(input).handler(({ data }) => listServer(data.value));
const startFn = createServerFn({ method: "POST", strict: false }).validator(input).handler(({ data }) => startServer(data.value));
const finishFn = createServerFn({ method: "POST", strict: false }).validator(input).handler(({ data }) => finishServer(data.value));
const removeFn = createServerFn({ method: "POST", strict: false }).validator(input).handler(({ data }) => removeServer(data.value));
const receivedFn = createServerFn({ method: "POST", strict: false }).validator(input).handler(({ data }) => listReceivedServer(data.value));
const thumbnailsFn = createServerFn({ method: "POST", strict: false }).validator(input).handler(({ data }) => thumbnailsServer(data.value));
const signFn = createServerFn({ method: "POST", strict: false }).validator(input).handler(({ data }) => signReceivedServer(data.value));

/** Every live file (pending or attached) of the caller's active attempt, all parts, oldest first. */
export async function listExamUploads(value: ExamUploadEditor): Promise<ExamUploadResult<{ files: ExamUploadFile[] }>> {
  return listFn({ data: { value } }) as Promise<ExamUploadResult<{ files: ExamUploadFile[] }>>;
}

/** Registers one pending file and returns its one-time signed upload URL. Reuse `key` for an exact retry. */
export async function startExamUpload(value: ExamUploadRegister): Promise<ExamUploadResult<{ fileId: string; url: string }>> {
  return startFn({ data: { value } }) as Promise<ExamUploadResult<{ fileId: string; url: string }>>;
}

/** Checks the uploaded bytes and attaches the file. Idempotent for an attached file. */
export async function finishExamUpload(value: ExamUploadTarget): Promise<ExamUploadResult<{ file: ExamUploadFile }>> {
  return finishFn({ data: { value } }) as Promise<ExamUploadResult<{ file: ExamUploadFile }>>;
}

/** Removes a pending or attached file that is not yet submitted. Idempotent. */
export async function removeExamUpload(value: ExamUploadTarget): Promise<ExamUploadResult<{ fileId: string }>> {
  return removeFn({ data: { value } }) as Promise<ExamUploadResult<{ fileId: string }>>;
}

/** Student: preview URLs for the caller's own attached photos (at most 20 ids). */
export async function signExamThumbnails(value: ExamUploadEditor & { fileIds: string[] }): Promise<ExamUploadResult<Record<string, FileThumbnail>>> {
  return thumbnailsFn({ data: { value } }) as Promise<ExamUploadResult<Record<string, FileThumbnail>>>;
}

/** Staff: files frozen into a student's accepted online submission. */
export async function listExamReceivedFiles(value: { academyId: string; examId: string; recordId: string }): Promise<ExamUploadResult<{ files: ExamReceivedFile[] }>> {
  return receivedFn({ data: { value } }) as Promise<ExamUploadResult<{ files: ExamReceivedFile[] }>>;
}

/** Staff: a 60-second private link to one accepted file. */
export async function signExamReceivedFile(value: { academyId: string; fileId: string }): Promise<ExamUploadResult<{ url: string; name: string; mime: string; expiresAt: string }>> {
  return signFn({ data: { value } }) as Promise<ExamUploadResult<{ url: string; name: string; mime: string; expiresAt: string }>>;
}
