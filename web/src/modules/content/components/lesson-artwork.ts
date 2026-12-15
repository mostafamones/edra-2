import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type { ArtworkChoice } from "@/components/shared/artwork/tile-picker";
import { useAcademyScope } from "@/modules/auth";

import { setLessonArtwork } from "../curriculum-actions";
import type { ContentDetail } from "../data";
import type { ContentLesson } from "../types";

/** Who may set a lesson's artwork: lesson editing rights, in an open year and not while archived (as the database). */
export const canSetLessonArtwork = (lesson: Pick<ContentLesson, "created_by" | "state">, userId: string, manager: boolean, closed: boolean) =>
  !closed && lesson.state !== "archived" && (manager || lesson.created_by === userId);

/** Saves a lesson's own artwork from its card: shown at once, a refusal reported, then everything reloads. */
export function useLessonArtwork(academyId: string) {
  const cache = useQueryClient();
  const isCurrent = useAcademyScope();
  return async (lesson: ContentLesson, { artwork, color }: ArtworkChoice) => {
    cache.setQueryData<ContentDetail>(["content", academyId, "lesson", lesson.id], current => current && { ...current, lesson: { ...current.lesson, artwork, artwork_color: color } });
    try {
      const result = await setLessonArtwork({ academyId, lessonId: lesson.id, artwork, color });
      if (!result.ok && isCurrent(academyId)) toast.error(result.message);
    } catch { if (isCurrent(academyId)) toast.error("Could not reach the server. Check your connection and try again."); }
    finally { if (isCurrent(academyId)) void cache.invalidateQueries({ queryKey: ["content", academyId] }); }
  };
}
