// Adds message records to a concern you take part in (the Staff room by default): finds the first record of each
// requested kind in the academy and sends them in one message, then reads the concern's records back as you see them.
// Concern records (the strip under a formal concern's header) are managed only by participating Owners, Head Admins
// and Admins through concern settings; this script reports them but never changes them.
export const description = "Send a message with records of several kinds to a concern and verify how they resolve";
export const writes = true;
export const params = {
  concern: { description: "Concern ID (see: call concerns); defaults to the Staff room" },
  kinds: { description: "Comma-separated picker kinds: student, group, session, schedule, assessment, submission, result, content_lesson", default: "student,group,assessment,content_lesson" },
  query: { description: "Search text for every kind", default: "" },
  body: { description: "Message text; omit for a records-only message" },
};

export default async function run(ctx, { concern, kinds, query, body }) {
  const concerns = await ctx.call("concerns");
  const target = concern ? concerns.find((item) => item.id === concern) : concerns.find((item) => item.staffRoom);
  if (!target) throw new Error(concern ? `You do not take part in concern ${concern}` : "No Staff room found");
  const records = [];
  const missing = [];
  for (const kind of String(kinds).split(",").map((value) => value.trim()).filter(Boolean)) {
    const found = (await ctx.call("records.search", { concernId: target.id, kind, query })).find((item) => item.label !== null && !records.some((record) => record.kind === item.kind && record.id === item.id));
    if (found) records.push({ kind: found.kind, id: found.id, label: found.label }); else missing.push(kind);
  }
  if (!records.length) throw new Error(`No records found for ${kinds}`);
  const sent = await ctx.call("concern.message", { concernId: target.id, body: body ?? null, key: ctx.key(`message:${target.id}`), records: records.slice(0, 10).map(({ kind, id }) => ({ kind, id })) });
  const after = await ctx.call("concern.records", { concernId: target.id });
  const message = sent.planned ? null : after.messages.find((item) => item.id === sent.messageId) ?? null;
  if (ctx.apply && (!message || message.records.length !== Math.min(records.length, 10))) throw new Error("The sent records did not read back");
  return { concern: target, chosen: records, missingKinds: missing, sent: sent.planned ? "planned" : { messageId: sent.messageId, seq: sent.seq }, readBack: message, concernRecords: after.concernRecords };
}
