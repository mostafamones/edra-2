import { fetchClassPrefill } from "../actions";
import type { ComposerPrefill } from "./composer";

/** `?compose&session=<id>` or `?compose&schedule=<id>&date=YYYY-MM-DD&time=HH:mm`: the class and its audience, or null. */
export async function prefillFromSearch(academyId: string, search: URLSearchParams): Promise<ComposerPrefill | null> {
  const session = search.get("session");
  const schedule = search.get("schedule");
  if (!session && !schedule) return null;
  const result = await fetchClassPrefill({ academyId, sessionId: session, scheduleId: session ? null : schedule, date: search.get("date"), time: search.get("time") });
  if (!result.ok || !result.data) return null;
  return { targets: [result.data.target], class: result.data.class, linked: result.data.linked };
}

/** The staff path that opens the composer for one class. */
export function composeHref(target: { sessionId: string } | { scheduleId: string; date: string; time: string }) {
  const params = new URLSearchParams({ compose: "1", ...("sessionId" in target ? { session: target.sessionId } : { schedule: target.scheduleId, date: target.date, time: target.time }) });
  return `/app/announcements?${params}`;
}
