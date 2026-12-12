import { useLayoutEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useImages } from "@/components/shared/assessment/images/context";
import { imageToken, MAX_QUESTION_IMAGES, questionImageCount } from "@/components/shared/assessment/images/tokens";
import type { EditorQuestion } from "@/components/shared/assessment/parts/config";
import { useAcademyScope, useAuth } from "@/modules/auth";
import type { BankPayload, BankSummary } from "./bank-contract";
import { bankDetailOptions, questionTitle } from "./queries";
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

type Target = PartFit & {
  partTitle?: string;
  iconOnly?: boolean;
  full: boolean;
  remaining: number;
  append: (questions: EditorQuestion[]) => boolean;
};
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

/** Add from Question Bank for an editable part of an assignment or exam: browse folders, multi-select, preview, then add copies in one batch. */
export function AssessmentQuestionPicker({ academyId, academySlug, partTitle, iconOnly, full, remaining, append, ...fit }: Props) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isCurrent = useAcademyScope();
  const { upload } = useImages();
  const active = useRef(false);
  const pending = useRef(false);
  useLayoutEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  if (!user) return null;
  const scope = { academyId, academySlug, accountId: user.id };

  async function commit(ids: string[], close: () => void): Promise<string | null> {
    if (pending.current || ids.length === 0 || !isCurrent(academyId)) return null;
    if (full || ids.length > remaining) {
      return remaining <= 0
        ? "This part is full."
        : `This part can hold ${remaining} more ${remaining === 1 ? "question" : "questions"}.`;
    }
    pending.current = true;
    try {
      const details = await Promise.all(ids.map(id => queryClient.ensureQueryData(bankDetailOptions(scope, id))));
      if (!active.current || !isCurrent(academyId)) return null;

      // Validate every selected question before uploading figures or modifying the part.
      for (const detail of details) {
        const reason = questionMismatch(fit, detail.payload);
        if (reason) return `${questionTitle(detail.payload.printedNumber)}: ${reason}`;
      }

      // Authored images are already stored for this academy and are reused; PDF figures are uploaded once.
      const prepared = await Promise.all(details.map(async detail => {
        const { payload } = detail;
        const files = payload.visuals.map((visual, index) => {
          const bytes = Uint8Array.from(atob(visual.image.split(",")[1]), char => char.charCodeAt(0));
          return new File([bytes], `question-figure-${index + 1}.jpg`, { type: "image/jpeg" });
        });
        const uploads = files.map(upload);
        const finished = await Promise.all(uploads.map(item => item?.done ?? false));
        if (!finished.every(Boolean)) throw new Error("upload");
        const prompt = [payload.prompt, ...uploads.map(item => imageToken(item!.id))].join("\n");
        const choices = payload.choices.map(choice => ({ label: choice.text, isCorrect: choice.key === payload.answer }));
        return { prompt, choices, maxScore: "1", modelAnswer: payload.modelAnswer ?? "" } satisfies EditorQuestion;
      }));

      if (!active.current || !isCurrent(academyId)) return null;
      if (!append(prepared)) return "Couldn’t add these questions. Check the part and try again.";
      toast.success(prepared.length === 1 ? "Added 1 question to part" : `Added ${prepared.length} questions to part`);
      close();
      return null;
    } catch (caught) {
      if (!active.current || !isCurrent(academyId)) return null;
      if (caught instanceof Error && caught.message === "upload") {
        return "Couldn’t upload a question figure. Nothing was added; try again.";
      }
      return "Couldn’t add the selected questions. Try again.";
    } finally {
      pending.current = false;
    }
  }

  return (
    <SavedBank
      key={JSON.stringify([academyId, user.id, fit.kind])}
      scope={scope}
      title={partTitle}
      iconOnly={iconOnly}
      disabled={full}
      remaining={remaining}
      fit={(row: BankSummary) => partMismatch(fit, row.choice)}
      checkDetail={question => questionMismatch(fit, question)}
      onCommit={commit}
    />
  );
}
