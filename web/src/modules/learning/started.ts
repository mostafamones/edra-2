type Progress = { items: { completed: boolean; watchedSeconds?: number }[]; completed?: number; total?: number };

/** Started means at least one item was completed or partly watched. */
export function lessonStarted(lesson: { progress?: Progress }) {
  return lesson.progress?.items.some((item) => item.completed || (item.watchedSeconds ?? 0) > 0) ?? false;
}
