import { useState } from "react";

import { Segmented } from "@/components/shared/segmented";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { writtenModeOf, type Answers, type EditorDocument, type EditorPart, type StudentAssignmentFailure, type WrittenMode } from "../types";
import { AssignmentInstructions, StudentAssignmentPart, UploadPrompts } from "./part";
import { StudentAssignmentUploads } from "./uploads";

type Editor = () => { academyId: string; assignmentId: string; token: string };
type Props = {
  part: EditorPart; doc: EditorDocument; editor: Editor; answers: Answers; conflicts: Answers;
  inOrder: <T>(run: () => Promise<T>) => Promise<T>; alive: React.RefObject<boolean>;
  /** Saves, uploads or a switch are in flight: the response cannot change yet. */
  busy: boolean;
  badge?: React.ReactNode;
  /** The assignment's instructions, shown with the part's in a tooltip beside the part title. */
  instructions?: string | null;
  onDocument: (doc: EditorDocument) => void; onUploading: (delta: 1 | -1) => void; onFailure: (failure: StudentAssignmentFailure) => void;
  onChoose: (questionId: string, value: string | null) => void;
  onResolve: (questionId: string, keep: "saved" | "mine") => void;
  /** Changes the part's active response; resolves to an error message or null. */
  onMode: (partId: string, mode: WrittenMode, discard: boolean) => Promise<string | null>;
};

const MODES = [{ value: "files" as const, label: "Upload files" }, { value: "text" as const, label: "Text" }];

/**
 * One Written Work part. Files mode shows uploads only; text mode adds plain text beside the
 * uploads. Switching to text keeps every file; leaving text asks before removing written text.
 */
export function StudentAssignmentWrittenWork({ part, doc, editor, answers, conflicts, inOrder, alive, busy, badge, instructions, onDocument, onUploading, onFailure, onChoose, onResolve, onMode }: Props) {
  const mode = writtenModeOf(part) ?? "files";
  const [confirming, setConfirming] = useState<WrittenMode | null>(null);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    if (next === "files" && hasText) setConfirming(next);
    else void change(next, false);
  }

  return (
    <section aria-labelledby={`part-${part.id}`} className="flex flex-col gap-4">
      {/* The instructions live in the tooltip beside the title. */}
      <div className="flex items-center justify-between gap-3">
        <h2 id={`part-${part.id}`} className="min-w-0 text-lg font-semibold break-words">{part.title}</h2>
        <div className="flex shrink-0 items-center gap-2">{badge}<AssignmentInstructions part={part} instructions={instructions} /></div>
      </div>
      {(mode === "text" || part.questions.some((question) => !question.excluded)) && (
        <Segmented label="Answer with" value={mode} options={MODES} disabled={busy || switching} onChange={choose} />
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {mode === "files"
        ? <UploadPrompts part={part} />
        : <StudentAssignmentPart part={part} answers={answers} conflicts={conflicts} onChoose={onChoose} onResolve={onResolve} showInstructions={false} />}
      <StudentAssignmentUploads part={part} doc={doc} editor={editor} inOrder={inOrder} alive={alive} onDocument={onDocument} onUploading={onUploading} onFailure={onFailure} />
      <AlertDialog open={confirming !== null} onOpenChange={(open) => { if (!open && !switching) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove your text?</AlertDialogTitle>
            <AlertDialogDescription>{`Answering with files only removes the text written for ${part.title}.`}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={switching}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={switching} onClick={(event) => { event.preventDefault(); if (confirming) void change(confirming, true); }}>
              Remove text
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
