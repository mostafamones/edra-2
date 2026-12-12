import { detachDraft } from "../authoring";
import type { EditorChoice, EditorPart } from "./config";

/** Scoring and file submission are part-scoped. Move just the selected question when siblings remain. */
export function convertQuestion(parts: EditorPart[], index: number, current: number, next: string, choices: EditorChoice[], maxParts: number, maxQuestions: number) {
  const part = parts[index];
  const question = part.questions[current];
  const kind = next === "essay" ? "file_upload" : next;
  const responseMode = next === "essay" ? "upload" : undefined;
  const updated = [...parts];
  const converted = { ...detachDraft(question), _draftId: question._draftId, choices };
  if (part.questions.length === 1) {
    updated[index] = { ...part, kind, responseMode, questions: [{ ...question, choices }] };
    return { parts: updated, position: index, selected: 0 };
  }

  const match = parts.findIndex((entry, i) => i !== index && entry.instructions === part.instructions &&
    entry.kind === kind && entry.responseMode === responseMode && entry.questions.length < maxQuestions);
  if (match < 0 && parts.length >= maxParts) return null;
  updated[index] = { ...part, questions: part.questions.filter((_, i) => i !== current) };
  const position = match < 0 ? index + 1 : match;
  if (match < 0) {
    updated.splice(position, 0, {
      ...detachDraft(part), title: `Part ${parts.length + 1}`, kind, responseMode, questions: [converted],
    });
  } else {
    updated[position] = { ...parts[position], questions: [...parts[position].questions, converted] };
  }
  return { parts: updated, position, selected: updated[position].questions.length - 1 };
}
