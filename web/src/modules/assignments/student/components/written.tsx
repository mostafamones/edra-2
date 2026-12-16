import { useState } from "react";

import { Segmented } from "@/components/shared/segmented";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { writtenModeOf, type Answers, type EditorDocument, type EditorPart, type StudentAssignmentFailure, type WrittenMode } from "../types";
import { StudentAssignmentPart, UploadPrompts } from "./part";
import { StudentAssignmentUploads } from "./uploads";

type Editor = () => { academyId: string; assignmentId: string; token: string };
type Props = {
  part: EditorPart; doc: EditorDocument; editor: Editor; answers: Answers; conflicts: Answers;
  inOrder: <T>(run: () => Promise<T>) => Promise<T>; alive: React.RefObject<boolean>;
  /** Saves, uploads or a switch are in flight: the response cannot change yet. */
  busy: boolean;
  badge?: React.ReactNode;
  onDocument: (doc: EditorDocument) => void; onUploading: (delta: 1 | -1) => void; onFailure: (failure: StudentAssignmentFailure) => void;
  onChoose: (questionId: string, value: string | null) => void;
  onResolve: (questionId: string, keep: "saved" | "mine") => void;
  /** Changes the part's active response; resolves to an error message or null. */
  onMode: (partId: string, mode: WrittenMode, discard: boolean) => Promise<string | null>;
};

const MODES = [{ value: "files" as const, label: "Upload files" }, { value: "text" as const, label: "Text" }];

/**
 * One Written Work part with one active response: accepted files or plain text. Switching never
 * silently drops work; a change that would remove files or text asks first.
 */
export function StudentAssignmentWrittenWork({ part, doc, editor, answers, conflicts, inOrder, alive, busy, badge, onDocument, onUploading, onFailure, onChoose, onResolve, onMode }: Props) {
  const mode = writtenModeOf(part) ?? "files";
  const [confirming, setConfirming] = useState<WrittenMode | null>(null);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasFiles = doc.files.some((file) => file.partId === part.id);
  const hasText = part.questions.some((question) => (answers[question.id] ?? "").trim() !== "");

  async function change(next: WrittenMode, discard: boolean) {
    setSwitching(true);
    setError(null);
    const problem = await onMode(part.id, next, discard);
    if (!alive.current) return;
    setSwitching(false);
    setConfirming(null);
    setError(problem);
  }

  function choose(next: WrittenMode) {
    if (next === mode) return;
    if (mode === "files" ? hasFiles : hasText) setConfirming(next);
    else void change(next, false);
  }

  return (
    <section aria-labelledby={`part-${part.id}`} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={`part-${part.id}`} className="text-lg font-semibold">{part.title}</h2>
          {part.instructions && <p className="whitespace-pre-wrap text-sm">{part.instructions}</p>}
        </div>
        {badge}
      </div>
      {(mode === "text" || part.questions.some((question) => !question.excluded)) && (
        <Segmented label="Answer with" value={mode} options={MODES} disabled={busy || switching} onChange={choose} />
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {mode === "files" ? (
        <>
          <UploadPrompts part={part} />
          <StudentAssignmentUploads part={part} doc={doc} editor={editor} inOrder={inOrder} alive={alive} onDocument={onDocument} onUploading={onUploading} onFailure={onFailure} />
        </>
      ) : (
        <StudentAssignmentPart part={part} answers={answers} conflicts={conflicts} onChoose={onChoose} onResolve={onResolve} />
      )}
      <AlertDialog open={confirming !== null} onOpenChange={(open) => { if (!open && !switching) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirming === "text" ? "Remove your files?" : "Remove your text?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming === "text" ? `Answering with text removes the files added to ${part.title}.` : `Uploading files removes the text written for ${part.title}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={switching}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={switching} onClick={(event) => { event.preventDefault(); if (confirming) void change(confirming, true); }}>
              {confirming === "text" ? "Remove files" : "Remove text"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
