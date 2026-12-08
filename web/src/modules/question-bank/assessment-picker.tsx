import { useLayoutEffect, useRef, useState } from "react";
import { useImages } from "@/components/shared/assessment/images/context";
import { imageToken, MAX_QUESTION_IMAGES, questionImageCount } from "@/components/shared/assessment/images/tokens";
import type { EditorQuestion } from "@/components/shared/assessment/parts/config";
import { Button } from "@/components/ui/button";
import { useAcademyScope, useAuth } from "@/modules/auth";
import type { BankPayload, BankSummary } from "./bank-contract";
import { SavedBank } from "./saved-bank";

/** What a part accepts: its type, and the text, choice and image limits of its assessment type. */
export type PartFit = {
  kind: string;
  /** Part types taking choice questions, and part types taking written questions. */
  choiceKinds: readonly string[];
  writtenKinds: readonly string[];
  maxChoices: number;
  maxPrompt: number;
  maxChoice: number;
};

type Target = PartFit & { full: boolean; append: (question: EditorQuestion) => boolean };
type Props = Target & { academyId: string; academySlug: string };

/** Why a question can't go into this part, or null when it fits. Checks the type only; limits need the full question. */
export function partMismatch(fit: PartFit, choice: boolean) {
  const accepted = choice ? fit.choiceKinds : fit.writtenKinds;
  if (accepted.includes(fit.kind)) return null;
  return choice ? (fit.choiceKinds.length ? "Needs a Question Sheet" : "Not available here") : (fit.writtenKinds.length ? "Needs Written Work" : "Not available here");
}

/** Why the full question can't be added to this part, or null. */
export function questionMismatch(fit: PartFit, question: BankPayload) {
  const type = partMismatch(fit, question.choices.length > 0);
  if (type) return `${type}.`;
  const images = questionImageCount({ prompt: question.prompt, choices: question.choices.map(choice => ({ label: choice.text })) }) + question.visuals.length;
  const prompt = question.prompt.length + question.visuals.length * (imageToken("0".repeat(36)).length + 1);
  if (question.choices.length > fit.maxChoices) return `This part allows up to ${fit.maxChoices} choices.`;
  if (question.choices.some(choice => choice.text.length > fit.maxChoice)) return `Choices in this part can be up to ${fit.maxChoice} characters.`;
  if (images > MAX_QUESTION_IMAGES) return `A question can have up to ${MAX_QUESTION_IMAGES} images.`;
  if (prompt > fit.maxPrompt) return `Question text in this part can be up to ${fit.maxPrompt} characters.`;
  return null;
}

/** Add from Question Bank for an editable part of an assignment or exam: search, filter, preview, then add a copy. */
export function AssessmentQuestionPicker({ academyId, academySlug, ...target }: Props) {
  const { user } = useAuth();
  if (!user) return null;
  return <SavedBank key={JSON.stringify([academyId, user.id, target.kind])} scope={{ academyId, academySlug, accountId: user.id }}
    disabled={target.full} fit={(row: BankSummary) => partMismatch(target, row.choice)}
    onPick={(question, close) => <AddQuestion {...target} question={question} close={close} academyId={academyId} />} />;
}

function AddQuestion({ question, close, academyId, full, append, ...fit }: Target & {
  question: BankPayload; close: () => void; academyId: string;
}) {
  const [status, setStatus] = useState<"idle" | "adding" | "error">("idle");
  const active = useRef(false);
  const pending = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const isCurrent = useAcademyScope();
  const { upload } = useImages();
  const reason = full ? "This part is full." : questionMismatch(fit, question);

  async function add() {
    if (pending.current || reason || !isCurrent(academyId)) return;
    pending.current = true;
    setStatus("adding");
    try {
      // Authored images are already stored for this academy and are reused; PDF figures are uploaded once.
      const files = question.visuals.map((visual, index) => {
        const bytes = Uint8Array.from(atob(visual.image.split(",")[1]), char => char.charCodeAt(0));
        return new File([bytes], `question-figure-${index + 1}.jpg`, { type: "image/jpeg" });
      });
      const uploads = files.map(upload);
      const finished = await Promise.all(uploads.map(item => item?.done ?? false));
      if (!active.current || !isCurrent(academyId)) return;
      if (!finished.every(Boolean)) throw new Error("Upload failed");
      const prompt = [question.prompt, ...uploads.map(item => imageToken(item!.id))].join("\n");
      const choices = question.choices.map(choice => ({ label: choice.text, isCorrect: choice.key === question.answer }));
      if (!append({ prompt, choices, maxScore: "1", modelAnswer: question.modelAnswer ?? "" })) throw new Error("Part changed");
      close();
    } catch {
      if (active.current && isCurrent(academyId)) setStatus("error");
    } finally { pending.current = false; }
  }

  return <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t bg-background pt-3">
    {reason && <p className="me-auto text-sm text-muted-foreground">{reason}</p>}
    {status === "error" && <p role="alert" className="me-auto text-sm text-destructive">Couldn’t add this question. Check the part and try again.</p>}
    <Button type="button" disabled={!!reason || status === "adding"} onClick={() => void add()}>
      {status === "adding" ? "Adding" : "Add to part"}
    </Button>
  </div>;
}
