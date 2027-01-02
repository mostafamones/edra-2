import "@tanstack/react-start/server-only";
import { z } from "zod";
import { createConcern, reopenConcern, sendConcernMessage, settleConcern } from "@/modules/concerns/actions.server";
import { listConcernInbox, readConcern, readConcernMessages, searchConcernThreads } from "@/modules/concerns/mcp.server";
import { academyId, audit, check, lowRisk, unwrap, type ToolKit } from "./toolkit.server";

/**
 * Concerns: staff-only threads between participants. Nothing here reaches students or parents, so changes run
 * directly; the database rechecks participation, role and lifecycle version on every call.
 */

const concernId = z.guid().describe("Concern id from list_concerns or search_concerns.");
const body = z.string().trim().min(1).max(4000);

type Message = { id: string; seq: number; authorName: string | null; body: string | null; createdAt: string; editedAt: string | null; deletedAt: string | null;
  replyTo: { seq: number } | null; attachments: unknown[]; records: unknown[] };
const message = (item: Message) => ({
  id: item.id, seq: item.seq, author: item.authorName, body: item.deletedAt ? null : item.body, deleted: item.deletedAt !== null,
  createdAt: item.createdAt, edited: item.editedAt !== null, replyToSeq: item.replyTo?.seq ?? null, attachments: item.attachments.length, records: item.records,
});

export function registerConcernTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("list_concerns", {
    title: "List concerns", description: "List the staff concern threads you participate in, most recently active first, with unread counts and the last message. Pass the last item's updatedAt and id to continue.",
    inputSchema: z.strictObject({
      academyId, status: z.enum(["ongoing", "settled"]).optional(), limit: z.number().int().min(1).max(50).default(20),
      before: z.strictObject({ updatedAt: z.iso.datetime({ offset: true }), id: z.guid() }).optional(),
    }), ...read,
  }, ({ academyId: id, status, limit, before }) => respond(async () => {
    const page = unwrap(await listConcernInbox(authority, academy(id), { status, limit, beforeUpdatedAt: before?.updatedAt, beforeId: before?.id }));
    return { hasMore: page.hasMore, concerns: page.concerns.map(item => ({
      id: item.id, title: item.title, status: item.status, direct: item.direct, updatedAt: item.updatedAt, unread: item.unread, unreadMentions: item.unreadMentions,
      participants: item.participants.map(person => person.name), last: item.last && { author: item.last.authorName, body: item.last.deleted ? null : item.last.body, at: item.last.createdAt },
    })) };
  }));

  server.registerTool("search_concerns", {
    title: "Search concerns", description: "Search your concern threads by title and message text.",
    inputSchema: z.strictObject({ academyId, query: z.string().trim().min(1).max(200) }), ...read,
  }, ({ academyId: id, query }) => respond(async () => ({
    results: unwrap(await searchConcernThreads(authority, academy(id), query)).map(hit => ({
      concernId: hit.concernId, title: hit.title, status: hit.status, direct: hit.direct, messageSeq: hit.seq, author: hit.authorName, body: hit.body, at: hit.createdAt,
    })),
  })));

  server.registerTool("get_concern", {
    title: "Read concern", description: "Read a concern thread: title, status, version (needed to settle or reopen), participants and up to 50 messages before beforeSeq (the newest when omitted). Does not mark anything read.",
    inputSchema: z.strictObject({ academyId, concernId, beforeSeq: z.number().int().min(1).optional() }), ...read,
  }, ({ academyId: id, concernId: concern, beforeSeq }) => respond(async () => {
    const target = academy(id);
    const [detail, thread] = await Promise.all([readConcern(authority, target, concern).then(unwrap), readConcernMessages(authority, target, concern, beforeSeq).then(unwrap)]);
    return {
      concern: {
        id: detail.id, title: detail.title, status: detail.status, version: detail.version, direct: detail.direct, outcome: detail.outcome,
        settledAt: detail.settledAt, settledBy: detail.settledByName, canManage: detail.canManage,
        participants: detail.participants.map(person => ({ userId: person.userId, name: person.name })),
      },
      hasMore: thread.hasMore, messages: thread.messages.map(message),
    };
  }));

  if (!context.canEdit) return;

  server.registerTool("send_concern_message", {
    title: "Send concern message", description: "Post a text message in a concern thread as you. Participants are notified. Optionally reply to a message id.",
    inputSchema: z.strictObject({ academyId, concernId, body, replyToId: z.guid().optional() }), ...write(lowRisk),
  }, ({ academyId: id, concernId: concern, body: text, replyToId }) => respond(async () => {
    const target = academy(id);
    const result = check(await sendConcernMessage({ academyId: target, concernId: concern, messageId: crypto.randomUUID(), body: text, replyToId: replyToId ?? null, mentions: [] }, authority));
    audit(context, target, "concern.message", concern);
    return { message: message(result.message) };
  }));

  server.registerTool("create_concern", {
    title: "Create concern", description: "Open a concern thread with an opening message (Owners, Head Admins and Admins), with the whole team or the listed staff user ids. Participants are notified.",
    inputSchema: z.strictObject({
      academyId, title: z.string().trim().min(1).max(120), body, wholeTeam: z.boolean().default(false), participantIds: z.array(z.guid()).max(100).default([]),
    }).refine(input => input.wholeTeam || input.participantIds.length > 0, "Choose the whole team or at least one participant."), ...write(lowRisk),
  }, ({ academyId: id, title, body: text, wholeTeam, participantIds }) => respond(async () => {
    const target = academy(id);
    const result = check(await createConcern({
      academyId: target, concernId: crypto.randomUUID(), messageId: crypto.randomUUID(), title, body: text, participantIds, wholeTeam, mentions: [],
    }, authority));
    audit(context, target, "concern.create", result.concernId);
    return { concernId: result.concernId };
  }));

  server.registerTool("settle_concern", {
    title: "Settle concern", description: "Settle an ongoing concern with an outcome note (participating Owners, Head Admins and Admins). Pass the version from get_concern; a concern that changed since is refused.",
    inputSchema: z.strictObject({ academyId, concernId, outcome: body, expectedVersion: z.number().int().min(1) }), ...write(lowRisk),
  }, ({ academyId: id, concernId: concern, outcome, expectedVersion }) => respond(async () => {
    const target = academy(id);
    const result = check(await settleConcern({ academyId: target, concernId: concern, outcome, expectedVersion, requestId: crypto.randomUUID() }, authority));
    audit(context, target, "concern.settle", concern);
    return { concern: result.state };
  }));

  server.registerTool("reopen_concern", {
    title: "Reopen concern", description: "Reopen a settled concern with a reason (participating Owners, Head Admins and Admins), against the version from get_concern.",
    inputSchema: z.strictObject({ academyId, concernId, reason: body, expectedVersion: z.number().int().min(1) }), ...write(lowRisk),
  }, ({ academyId: id, concernId: concern, reason, expectedVersion }) => respond(async () => {
    const target = academy(id);
    const result = check(await reopenConcern({ academyId: target, concernId: concern, reason, expectedVersion, requestId: crypto.randomUUID() }, authority));
    audit(context, target, "concern.reopen", concern);
    return { concern: result.state };
  }));
}
