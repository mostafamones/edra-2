import { useCallback, useEffect, useRef, useState } from "react";
import { newUuid } from "@/lib/uuid";
import { WORK_FILE_MAX_COUNT, uploadToSignedUrl, workFileMime, workFileProblem } from "@/modules/assignments/browser";
import { useFileThumbnails } from "@/components/shared/assessment/files";
import { finishExamUpload, listExamUploads, removeExamUpload, signExamThumbnails, startExamUpload, type ExamUploadFile } from "../../uploads";
import type { AnsweringController } from "../answering/controller";
import type { UploadRow } from "./uploads";

type Entry = UploadRow & { partId: string; fileId?: string; sent?: boolean };
function fromServer(file: ExamUploadFile): Entry {
  return { id: file.id, fileId: file.id, partId: file.partId, name: file.name, mime: file.mime, size: file.size, status: file.state === "complete" ? "accepted" : "pending" };
}

/** Owned by the attempt, not the current question. A claim change invalidates every outstanding callback. */
export function useExamFiles(controller: AnsweringController, academyId: string, examId: string, enabled: boolean) {
  const [files, setFiles] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  function setPartError(partId: string, message?: string) {
    setErrors((previous) => ({ ...previous, [partId]: message }));
  }
  const [loadError, setLoadError] = useState<string>();
  const [revision, setRevision] = useState(0);
  const token = controller.currentToken();
  const generation = controller.currentGeneration();
  const epoch = useRef(0);
  const scope = enabled ? `${generation}:${revision}` : null;
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  if (loadedScope !== scope) {
    setLoadedScope(scope);
    setLoading(enabled);
    // The parent is keyed by attempt. Keep local picks private to this attempt across lease recovery.
    setFiles((rows) => rows.filter((row) => row.local).map((row) => ({ ...row, status: "failed", problem: row.problem ?? "Upload interrupted. Try again." })));
    setLoadError(undefined);
    setErrors({});
  }
  const claim = { academyId, examId, token, generation };
  // Attached photos get short-lived signed previews through the fenced list command.
  const thumbnails = useFileThumbnails(files.filter((file) => file.status === "accepted" && file.fileId && file.mime?.startsWith("image/")).map((file) => file.fileId!),
    async (fileIds) => { const result = await signExamThumbnails({ academyId, examId, token, generation, fileIds }); return result.ok ? result.data : null; });
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const request = ++epoch.current;
    if (!enabled) return;
    void listExamUploads({ academyId, examId, token, generation }).then((result) => {
      if (request !== epoch.current) return;
      if (result.ok) setFiles((rows) => {
        const remote = result.data.files.map(fromServer);
        const retained = rows.filter((row) => row.local && !remote.some((file) => file.id === row.fileId && file.status === "accepted"));
        return [...remote.filter((file) => !retained.some((row) => row.fileId === file.id)), ...retained];
      });
      else {
        setLoadError(result.message);
        if (result.code === "editor_lost" || result.code === "finalized") controller.resync();
      }
    }).catch(() => {
      if (request === epoch.current) setLoadError("Couldn’t load files. Try again.");
    }).finally(() => { if (request === epoch.current) setLoading(false); });
    return () => { epoch.current = request + 1; };
  }, [controller, academyId, examId, token, generation, enabled, revision]);

  function update(id: string) {
    const request = epoch.current;
    const valid = () => request === epoch.current && controller.currentGeneration() === generation && controller.canReadImages();
    const patch = (change: Partial<Entry>) => {
      if (valid()) setFiles((rows) => rows.map((row) => row.id === id ? { ...row, ...change } : row));
    };
    const drop = () => { if (valid()) setFiles((rows) => rows.filter((row) => row.id !== id)); };
    return { valid, patch, drop };
  }

  async function send(entry: Entry) {
    const file = entry.local;
    if ((!file && !entry.fileId) || !controller.editable) return;
    const { valid, patch, drop } = update(entry.id);
    const fail = (message: string, code?: string) => {
      patch({ status: "failed", problem: message });
      if (code === "editor_lost" || code === "finalized") controller.resync();
    };
    patch({ status: "uploading", progress: entry.sent || !file ? 1 : 0, problem: undefined });
    try {
      let fileId = entry.fileId;
      if (file && !entry.sent) {
        const mime = workFileMime(file)!;
        const start = await startExamUpload({ ...claim, key: entry.id, partId: entry.partId, name: entry.name, mime, size: file.size });
        if (!valid()) return;
        if (!start.ok) {
          if (start.code === "file_unavailable" || start.code === "idempotency_conflict") {
            patch({ id: newUuid(), fileId: undefined, status: "failed", problem: start.message });
            return;
          }
          return fail(start.message, start.code);
        }
        fileId = start.data.fileId;
        patch({ fileId });
        // An interrupted PUT can still have reached storage. Let the server check before sending bytes again.
        const sent = await uploadToSignedUrl(start.data.url, file, mime, (progress) => patch({ progress }));
        if (!valid()) return;
        patch({ sent, progress: 1 });
      }
      if (!fileId || !valid()) return;
      const finish = await finishExamUpload({ ...claim, fileId });
      if (!valid()) return;
      if (!finish.ok) {
        if (finish.code === "unsupported_file") { drop(); setPartError(entry.partId, `${entry.name}: ${finish.message}`); return; }
        if (finish.code === "file_unavailable") {
          if (!file) { patch({ status: "pending", problem: "Remove this file and select it again." }); return; }
          patch({ sent: false });
        }
        return fail(finish.message, finish.code);
      }
      patch({ ...fromServer(finish.data.file), local: undefined, problem: undefined });
    } catch { fail("Couldn’t confirm the upload. Try again."); }
  }

  async function remove(entry: Entry) {
    if (!controller.editable) return;
    const { valid, patch, drop } = update(entry.id);
    if (!entry.fileId) { drop(); return; }
    patch({ status: "removing", problem: undefined });
    try {
      const result = await removeExamUpload({ ...claim, fileId: entry.fileId });
      if (!valid()) return;
      if (result.ok) drop();
      else {
        patch({ status: entry.status, problem: result.message });
        if (result.code === "editor_lost" || result.code === "finalized") controller.resync();
      }
    } catch { patch({ status: entry.status, problem: "Couldn’t remove this file. Try again." }); }
  }

  const attached = new Set(files.filter((file) => file.status === "accepted").map((file) => file.partId));
  const busy = files.some((file) => file.status === "uploading" || file.status === "removing");
  const unfinished = files.find((file) => file.status !== "accepted");
  function forPart(partId: string) {
    const rows = files.filter((file) => file.partId === partId);
    return {
      rows: loading || loadError ? [] : rows.map((row) => ({ ...row, previews: row.fileId ? thumbnails[row.fileId] : undefined })), loading, error: loadError ?? errors[partId], disabled: !controller.editable,
      onReload: loadError ? reload : undefined,
      onChoose(chosen: File[]) {
        if (!controller.editable || loading || loadError) return;
        if (rows.length + chosen.length > WORK_FILE_MAX_COUNT) { setPartError(partId, `Each part accepts up to ${WORK_FILE_MAX_COUNT} files.`); return; }
        for (const file of chosen) {
          const problem = workFileProblem(file);
          if (problem) { setPartError(partId, `${file.name}: ${problem}`); return; }
        }
        setPartError(partId);
        const entries: Entry[] = chosen.map((file) => ({ id: newUuid(), partId, name: file.name.slice(0, 250) || "Upload", mime: workFileMime(file) ?? file.type, size: file.size, local: file, status: "uploading" }));
        setFiles((prev) => [...prev, ...entries]);
        for (const entry of entries) void send(entry);
      },
      onRetry(id: string) { const row = rows.find((file) => file.id === id); if (row) void send(row); },
      onRemove(id: string) { const row = rows.find((file) => file.id === id); if (row) void remove(row); },
    };
  }
  return { attached, busy, unfinished, loading, loadError, reload, forPart };
}
