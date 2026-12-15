import { ASSIGNMENT_PARTS } from "./config";
import { detachDraft } from "@/components/shared/assessment/authoring";
import { PartsList as SharedPartsList } from "@/components/shared/assessment/parts-list";
import { formMaxScore, MAX_PARTS, newPart, type FormPart } from "../../../validation";
import { summarizePart } from "./summary";

type Props = { locked: boolean; onEdit: (index: number) => void };


/** A part without stored ids, so it saves as a new part (an autosave may already have removed the original). */
const withoutIds = (part: FormPart): FormPart => detachDraft(part);

/** The assignment's parts as cards; with `locked` (marking started) nothing is added, removed or reordered. */
export function PartsList({ locked, onEdit }: Props) {
  return (
    <SharedPartsList<FormPart> config={ASSIGNMENT_PARTS} locked={locked} onEdit={onEdit} maxParts={MAX_PARTS} minParts={1} summarize={summarizePart}
      create={(position) => newPart(`Part ${position}`)} detach={withoutIds} total={formMaxScore} />
  );
}
