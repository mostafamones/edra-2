import { useEffect, useSyncExternalStore } from "react";

import type { ExamUploads } from "./model.ts";

/**
 * Subscribes a screen to an attempt's uploads and loads the server's live files when it mounts and whenever `fenceKey`
 * changes (a new editor token or generation after recovery). The model itself is created by the exam session owner,
 * which also passes it to the session as its `attachments` port and disposes it when the attempt screen closes.
 */
export function useExamUploads(uploads: ExamUploads | null, fenceKey: string | null): ExamUploads | null {
  useSyncExternalStore(uploads?.subscribe ?? noopSubscribe, () => uploads?.version ?? 0);
  useEffect(() => {
    if (uploads && fenceKey) void uploads.refresh();
  }, [uploads, fenceKey]);
  return uploads;
}

const noopSubscribe = () => () => {};
