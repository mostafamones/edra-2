import type { LearningLessonsData } from "../server";
import { listStatuses } from "../started";
import { LessonsList } from "./lessons-list";

export function LearningLessons({ data: { started, search, scope, view = "grid", statuses = [...listStatuses(started)], group = "none", fields, groups, now, academies } }: { data: LearningLessonsData }) {
  return <LessonsList started={started} search={search} scope={scope} initialView={view} initialStatuses={statuses} initialGroup={group} fields={fields} groups={groups} now={now} academies={academies} />;
}
