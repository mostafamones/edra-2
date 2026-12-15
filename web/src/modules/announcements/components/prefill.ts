import { fetchClassPrefill } from "../actions";
import type { ComposerPrefill } from "./composer";

/** A class to announce about: a started session, or one occurrence of a schedule (academy-local date and start time). */
export type ComposeTarget = { sessionId: string } | { scheduleId: string; date: string; time: string };

/** The linked class and its audience for a target, or null when the class is not available to this academy's open year. */
export async function prefillFor(academyId: string, target: ComposeTarget): Promise<ComposerPrefill | null> {
  const result = await fetchClassPrefill("sessionId" in target
    ? { academyId, sessionId: target.sessionId }
    : { academyId, scheduleId: target.scheduleId, date: target.date, time: target.time });
  if (!result.ok || !result.data) return null;
  return { targets: [result.data.target], class: result.data.class, linked: result.data.linked };
}

/** `?compose&session=<id>` or `?compose&schedule=<id>&date=YYYY-MM-DD&time=HH:mm` (shared links): the class and its audience, or null. */
export async function prefillFromSearch(academyId: string, search: URLSearchParams): Promise<ComposerPrefill | null> {
  const session = search.get("session");
  const schedule = search.get("schedule");
  if (session) return prefillFor(academyId, { sessionId: session });
  const date = search.get("date");
  const time = search.get("time");
  return schedule && date && time ? prefillFor(academyId, { scheduleId: schedule, date, time }) : null;
}

/** The staff path that opens the composer for one class (for links outside the academy layout). */
export function composeHref(target: ComposeTarget) {
  const params = new URLSearchParams({ compose: "1", ...("sessionId" in target ? { session: target.sessionId } : { schedule: target.scheduleId, date: target.date, time: target.time }) });
  return `/app/announcements?${params}`;
}
