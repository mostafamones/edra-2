import type { LessonDetail, LessonItem } from "../../api/studentLessons.ts";
import type { PlayerNeighbor } from "../player/neighbors.ts";
import { itemView } from "./lessonPage.ts";

/** Manual navigation may open earned answers and documents. Never step over an assessment or lock. */
export function mediaNeighbor(lesson: LessonDetail, item: LessonItem | undefined): PlayerNeighbor<string> | null {
  if (!item || item.kind === "assessment" || itemView(item, lesson).locked) return null;
  return { target: item.id, title: item.title, kind: item.kind === "explanation" ? "video" : "other", eligible: true };
}
