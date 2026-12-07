import type { LearningLessonsData } from "../server";
import { LessonTree } from "./tree";

export function LearningLessons({ data }: { data: LearningLessonsData }) {
  return <LessonTree key={JSON.stringify([data.userId, data.all, data.search, data.scope])} data={data} />;
}
