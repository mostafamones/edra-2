import { detachDraft } from "@/components/shared/assessment/authoring";
import { sheetParts } from "@/components/shared/assessment/sheet/config";
import type { SheetPart } from "@/components/shared/assessment/sheet/types";
import { MAX_CHOICES, MAX_QUESTIONS_PER_PART } from "../../validation";
import { KIND_HINTS, KIND_LABELS } from "../shared/labels";

/** What the shared part editor needs to know about exams. */
export const PARTS = sheetParts({ kindLabels: KIND_LABELS, kindHints: KIND_HINTS, maxQuestions: MAX_QUESTIONS_PER_PART, maxChoices: MAX_CHOICES });

/** A part without stored ids, so it saves as a new part (an autosave may already have removed the original). */
export const detach = <P extends SheetPart>(part: P): P => detachDraft(part);
