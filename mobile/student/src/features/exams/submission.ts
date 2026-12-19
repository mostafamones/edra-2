import type { ExamPart } from "../../api/exams.ts";
import type { ExamUploads } from "./uploads/model.ts";

export function fileReadiness(parts: readonly Pick<ExamPart, "kind" | "id">[], files: ExamUploads | null) {
  if (!parts.some((part) => part.kind === "written_work")) return "ready";
  if (!files) return "unavailable";
  if (files.loadError) return "failed";
  if (!files.loaded || files.refreshing) return "loading";
  if (files.pendingCount()) return "pending";
  if (parts.some((part) => files.rows(part.id).some((row) => row.status === "removing"))) return "removing";
  return "ready";
}
