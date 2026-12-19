import type { ClassTarget } from "../../api/attendance.ts";
import type { ClassItem } from "../../api/studentHome.ts";
import type { HomeContext } from "../home/seams.ts";

type RecordsContext = Pick<HomeContext, "scope" | "academies">;

/** Prefer the concrete session when a Home item also names its schedule. */
export function classTarget({ academyId, sessionId, scheduleId, startsAt }: ClassItem): ClassTarget | null {
  if (sessionId) return { academyId, sessionId, scheduleId: null };
  if (scheduleId) return { academyId, sessionId: null, scheduleId, startsAt };
  return null;
}

/** Current-year records stay readable when an academy suspends online access. */
export function canOpenRecords(context: RecordsContext, academyId: string | null, kind: "results" | "attendance" = "results"): boolean {
  return context.scope.isActive && context.academies.some((academy) =>
    (academyId === null || academy.id === academyId) && academy.access !== "no_current_year" &&
    (kind !== "attendance" || academy.participationType === "in_person"),
  );
}

/** Work and lessons reauthorize their own targets. Do not follow a link after known loss of online access. */
export function canFollowRecordsLink(context: RecordsContext, academyId: string): boolean {
  return context.scope.isActive && context.academies.some((academy) => academy.id === academyId && academy.access === "active");
}
