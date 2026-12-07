import { FloppyDiskIcon, SentIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { changeLesson, saveLessonVersion } from "../actions";
import { unwrapContent, type ContentLesson } from "../types";

export type LessonAction = "version" | "publish" | "submit";

export const LESSON_ACTIONS = {
  version: { label: "Save version", icon: FloppyDiskIcon, done: "Version saved." },
  publish: { label: "Publish changes", icon: Tick02Icon, done: "Changes published." },
  submit: { label: "Send for review", icon: SentIcon, done: "Sent for review." },
} satisfies Record<LessonAction, { label: string; icon: unknown; done: string }>;

/** The one next step for a lesson's working draft: a version until it's first published, then publishing (or asking a manager to) any edits. */
export function lessonAction(lesson: Pick<ContentLesson, "published_revision">, { editable, manager, changed }: { editable: boolean; manager: boolean; changed: boolean }): LessonAction | null {
  if (!editable) return null;
  if (!lesson.published_revision) return "version";
  if (!changed) return null;
  return manager ? "publish" : "submit";
}

export async function runLessonAction(target: { academyId: string; lessonId: string; version: number }, action: LessonAction) {
  unwrapContent(action === "version" ? await saveLessonVersion(target) : await changeLesson({ ...target, action }));
}
