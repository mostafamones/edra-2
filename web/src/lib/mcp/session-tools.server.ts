import "@tanstack/react-start/server-only";
import { z } from "zod";
import { listStartableSchedules } from "@/modules/schedules/server";
import { archiveSession, getSession, restoreSession, runEndSession, runStartSession } from "@/modules/sessions/server";
import { academyId, audit, check, lowRisk, prepares, ToolMessage, unwrap, type Executor, type ToolKit } from "./toolkit.server";

/** Schedules and live sessions. Starting and ending are everyday staff actions; archiving removes a session from counted attendance and needs confirmation. */

const sessionId = z.guid().describe("Session id from list_sessions or start_session.");

export const sessionExecutors: Record<string, Executor> = {
  "session.archive": async (context, academy, input: { sessionId: string; expectedVersion: number; idempotencyKey: string; note?: string }) => {
    const result = check(await archiveSession({ academyId: academy, ...input }, context.authority));
    if (result.outcome === "archived") audit(context, academy, "session.archive", input.sessionId);
    // "conflict": the session changed after the preview; nothing was archived.
    return { sessionId: input.sessionId, outcome: result.outcome, endedLive: result.endedLive, state: result.session.state };
  },
};

export function registerSessionTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("list_schedules", {
    title: "List schedules", description: "List the open year's schedules that sessions start from, by title, with weekly slots or dated meetings, whether each meets today, its live session id and whether you may start it.",
    inputSchema: z.strictObject({
      academyId, search: z.string().trim().max(100).optional(), limit: z.number().int().min(1).max(50).default(20), offset: z.number().int().min(0).default(0),
    }), ...read,
  }, ({ academyId: id, search, limit, offset }) => respond(async () => {
    const page = unwrap(await listStartableSchedules({ academyId: academy(id), search: search ?? null, limit, offset }, authority));
    return {
      today: page.today, timeZone: page.timeZone, nextOffset: page.nextOffset,
      schedules: page.schedules.map(item => ({
        id: item.id, title: item.title, kind: item.kind, group: item.groupName, level: item.levelName, track: item.trackName, location: item.location,
        slots: item.slots, meetings: item.meetings, meetsToday: item.meetsToday, liveSessionId: item.liveSessionId, canStart: item.canStart,
      })),
    };
  }));

  server.registerTool("get_session", {
    title: "Read session", description: "Read a session: schedule, group, state, start/end, archive state, version and roster (no phone numbers). Use get_session_attendance for statuses.",
    inputSchema: z.strictObject({ academyId, sessionId }), ...read,
  }, ({ academyId: id, sessionId: session }) => respond(async () => {
    const item = unwrap(await getSession(academy(id), session, authority));
    return { session: {
      id: item.id, scheduleId: item.scheduleId, title: item.scheduleTitle, group: item.groupName, level: item.levelName, track: item.trackName,
      location: item.location, state: item.state, startedAt: item.startedAt, startedByName: item.startedByName, autoEndAt: item.autoEndAt,
      endedAt: item.endedAt, endReason: item.endReason, archivedAt: item.sessionArchivedAt, version: item.metadataVersion,
      permittedActions: item.permittedActions,
      roster: item.roster.map(entry => ({
        studentRecordId: entry.annualStudentRecordId, fullName: entry.fullName, group: entry.groupName, archived: entry.archived, origin: entry.origin,
      })),
    } };
  }));

  if (!context.canEdit) return;

  server.registerTool("start_session", {
    title: "Start session", description: "Start a live session from a schedule (any time), or open the schedule's existing live session. Returns the session id.",
    inputSchema: z.strictObject({ academyId, scheduleId: z.guid().describe("Schedule id from list_schedules.") }), ...write(lowRisk),
  }, ({ academyId: id, scheduleId }) => respond(async () => {
    const target = academy(id);
    const result = check(await runStartSession({ academyId: target, scheduleId, startKey: crypto.randomUUID() }, authority));
    if (result.outcome !== "replayed") audit(context, target, "session.start", result.sessionId);
    return { sessionId: result.sessionId, outcome: result.outcome };
  }));

  server.registerTool("end_session", {
    title: "End session", description: "End a live session. Its roster and attendance stay as history; publishing attendance is separate.",
    inputSchema: z.strictObject({ academyId, sessionId }), ...write(lowRisk),
  }, ({ academyId: id, sessionId: session }) => respond(async () => {
    const target = academy(id);
    const result = check(await runEndSession({ academyId: target, sessionId: session }, authority));
    if (result.outcome === "ended") audit(context, target, "session.end", session);
    return { sessionId: session, outcome: result.outcome };
  }));

  server.registerTool("prepare_archive_session", {
    title: "Prepare to archive session", description: "Preview archiving a session (managers, open year): it stops counting toward attendance and becomes read-only; a live session is ended too. Returns a confirmationId; nothing changes until confirm_action.",
    inputSchema: z.strictObject({ academyId, sessionId, note: z.string().trim().max(500).optional() }), ...write(prepares),
  }, ({ academyId: id, sessionId: session, note }) => respond(async () => {
    const target = academy(id);
    const item = unwrap(await getSession(target, session, authority));
    if (!item.permittedActions.archive) throw new ToolMessage(item.sessionArchivedAt ? "This session is already archived." : "You can’t archive this session.");
    return context.pending.put("session.archive", target, {
      sessionId: session, expectedVersion: item.metadataVersion, idempotencyKey: crypto.randomUUID(), ...(note ? { note } : {}),
    }, {
      action: "Archive session", academy: context.academy(id).name, session: item.scheduleTitle, group: item.groupName, startedAt: item.startedAt,
      live: item.state === "live", impact: item.archiveImpact,
    });
  }));

  server.registerTool("restore_session", {
    title: "Restore session", description: "Restore an archived session (managers, open year): it counts toward attendance again and stays ended. Pass the version from get_session.",
    inputSchema: z.strictObject({ academyId, sessionId, expectedVersion: z.number().int().min(1) }), ...write(lowRisk),
  }, ({ academyId: id, sessionId: session, expectedVersion }) => respond(async () => {
    const target = academy(id);
    const result = check(await restoreSession({ academyId: target, sessionId: session, expectedVersion, idempotencyKey: crypto.randomUUID() }, authority));
    if (result.outcome === "restored") audit(context, target, "session.restore", session);
    return { sessionId: session, outcome: result.outcome, version: result.session.metadataVersion };
  }));
}
