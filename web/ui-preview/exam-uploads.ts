import type { ExamReceivedFile, ExamUploadFailure, ExamUploadFile, ExamUploadResult } from "../src/modules/exams/uploads/types";

/** Exam upload fixture: the attempt starts with no files, so the file check passes. Transfers are refused in the preview. */
const refused: ExamUploadFailure = { ok: false, code: "unavailable", message: "Preview only. Files are not uploaded." };

export async function listExamUploads(): Promise<ExamUploadResult<{ files: ExamUploadFile[] }>> {
  return { ok: true, data: { files: [] } };
}
export async function startExamUpload(): Promise<ExamUploadResult<{ fileId: string; url: string }>> { return refused; }
export async function finishExamUpload(): Promise<ExamUploadResult<{ file: ExamUploadFile }>> { return refused; }
export async function removeExamUpload(): Promise<ExamUploadResult<{ fileId: string }>> { return refused; }
export async function listExamReceivedFiles(): Promise<ExamUploadResult<{ files: ExamReceivedFile[] }>> { return refused; }
export async function signExamReceivedFile(): Promise<ExamUploadResult<{ url: string; name: string; mime: string; expiresAt: string }>> { return refused; }
/** No uploaded files in the preview, so there are no thumbnails to sign. */
export async function signExamThumbnails(): Promise<ExamUploadResult<Record<string, never>>> { return { ok: true, data: {} }; }
