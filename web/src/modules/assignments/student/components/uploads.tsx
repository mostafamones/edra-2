import { useRef, useState } from "react";
import { IconRefresh, IconTrash } from "@/components/shared/icons";

import { FileAction, FileCard, FileGrid, useFileThumbnails } from "@/components/shared/assessment/files";

import { newUuid } from "@/lib/uuid";

import { finishAssignmentUpload, readAssignmentEditor, removeAssignmentFile, signAssignmentFiles, startAssignmentUpload } from "../actions";
import { WORK_FILE_ACCEPT, WORK_FILE_MAX_COUNT, workFileMime, workFileProblem, type WorkFileType } from "../files";
import type { EditorDocument, EditorPart, StudentAssignmentFailure } from "../types";
import { uploadToSignedUrl } from "../upload";

type Editor = () => { academyId: string; assignmentId: string; token: string };
type Props = {
  part: EditorPart; doc: EditorDocument; editor: Editor;
  inOrder: <T>(run: () => Promise<T>) => Promise<T>; alive: React.RefObject<boolean>;
  onDocument: (doc: EditorDocument) => void; onUploading: (delta: 1 | -1) => void; onFailure: (failure: StudentAssignmentFailure) => void;
};
type Local = { id: string; file: File; mime: WorkFileType; progress: number; error: string | null };

const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * A Written Work part answered with files: up to 20 PDFs or photos for the whole part. Only files
 * the server has accepted count; a selected file that has not finished uploading must be retried or removed.
 */
export function StudentAssignmentUploads({ part, doc, editor, inOrder, alive, onDocument, onUploading, onFailure }: Props) {
  const [locals, setLocals] = useState<Local[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const files = doc.files.filter((file) => file.partId === part.id);
  const used = files.length + locals.filter((entry) => !entry.error).length;
  const thumbnails = useFileThumbnails(files.filter((file) => file.state === "complete" && file.mime.startsWith("image/")).map((file) => file.id),
    async (fileIds) => { const result = await signAssignmentFiles({ ...editor(), fileIds }); return result.ok ? result.data : null; });

  const update = (id: string, change: Partial<Local>) => setLocals((current) => current.map((entry) => entry.id === id ? { ...entry, ...change } : entry));

  async function upload(entry: Local) {
    onUploading(1);
    update(entry.id, { progress: 0, error: null });
    try {
      const generation = doc.generation;
      const started = await inOrder(() => startAssignmentUpload({
        ...editor(), operation: "register", generation, key: newUuid(), partId: part.id,
        name: entry.file.name.slice(0, 250) || "Upload", mime: entry.mime, size: entry.file.size,
      }));
      if (!alive.current) return;
      if (!started.ok) { onFailure(started); update(entry.id, { error: started.message }); return; }
      const sent = await uploadToSignedUrl(started.data.url, entry.file, entry.mime, (progress) => { if (alive.current) update(entry.id, { progress }); });
      if (!alive.current) return;
      if (!sent) {
        await inOrder(() => removeAssignmentFile({ ...editor(), operation: "remove", generation, key: newUuid(), fileId: started.data.fileId }));
        if (!alive.current) return;
        update(entry.id, { error: "Upload failed. Check your connection and retry." });
        return;
      }
      const finished = await inOrder(() => finishAssignmentUpload({ ...editor(), operation: "finish", generation, key: newUuid(), fileId: started.data.fileId }));
      if (!alive.current) return;
      if (!finished.ok) {
        onFailure(finished);
        update(entry.id, { error: finished.message });
        const read = await inOrder(() => readAssignmentEditor({ ...editor(), operation: "read" }));
        if (!alive.current) return;
        if (read.ok) onDocument(read.data);
        return;
      }
      onDocument(finished.data);
      setLocals((current) => current.filter((item) => item.id !== entry.id));
    } finally {
      if (alive.current) onUploading(-1);
    }
  }

  function choose(list: FileList | null) {
    setError(null);
    const chosen = [...(list ?? [])];
    if (input.current) input.current.value = "";
    if (used + chosen.length > WORK_FILE_MAX_COUNT) { setError(`Each Written Work part accepts up to ${WORK_FILE_MAX_COUNT} files.`); return; }
    for (const file of chosen) {
      const problem = workFileProblem(file);
      if (problem) { setError(`${file.name}: ${problem}`); return; }
    }
    const entries = chosen.flatMap((file) => { const mime = workFileMime(file); return mime ? [{ id: newUuid(), file, mime, progress: 0, error: null }] : []; });
    setLocals((current) => [...current, ...entries]);
    for (const entry of entries) void upload(entry);
  }

  async function remove(fileId: string) {
    setRemoving(fileId);
    const result = await inOrder(() => removeAssignmentFile({ ...editor(), operation: "remove", generation: doc.generation, key: newUuid(), fileId }));
    if (!alive.current) return;
    if (!result.ok) { onFailure(result); setError(result.message); }
    const read = await inOrder(() => readAssignmentEditor({ ...editor(), operation: "read" }));
    if (!alive.current) return;
    if (read.ok) onDocument(read.data);
    setRemoving(null);
  }

  return (
    <div className="flex flex-col gap-3">
      <input ref={input} type="file" multiple accept={WORK_FILE_ACCEPT} className="sr-only" id={`upload-${part.id}`} tabIndex={-1} onChange={(event) => choose(event.target.files)} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <FileGrid label={`Files for ${part.title || "this part"}`} addDisabled={used >= WORK_FILE_MAX_COUNT} onAdd={() => input.current?.click()}>
        {files.map((file) => (
          <FileCard key={file.id} name={file.name} mime={file.mime} previews={thumbnails[file.id]}
            detail={file.state === "complete" ? size(file.size) : "Upload didn’t finish"}
            actions={<FileAction label={`Remove ${file.name}`} tooltip="Remove" disabled={removing === file.id} onClick={() => void remove(file.id)}><IconTrash /></FileAction>} />
        ))}
        {locals.map((entry) => (
          <FileCard key={entry.id} name={entry.file.name} mime={entry.mime} file={entry.file}
            detail={entry.error ? <span role="alert" className="text-destructive">{entry.error}</span> : <span role="status">Uploading {Math.round(entry.progress * 100)}%</span>}
            progress={entry.error ? undefined : entry.progress}
            actions={entry.error && (
              <>
                <FileAction label={`Retry ${entry.file.name}`} tooltip="Retry" onClick={() => void upload(entry)}><IconRefresh /></FileAction>
                <FileAction label={`Remove ${entry.file.name}`} tooltip="Remove" onClick={() => setLocals((current) => current.filter((item) => item.id !== entry.id))}><IconTrash /></FileAction>
              </>
            )} />
        ))}
      </FileGrid>
    </div>
  );
}
