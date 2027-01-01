import "@tanstack/react-start/server-only";
import { z } from "zod";
import { changeReportLinkAs, getReportLinkAs, getStaffParentReportAs } from "@/modules/family/report.server";
import { academyId, audit, check, lowRisk, prepares, unwrap, type Executor, type ToolKit } from "./toolkit.server";

/**
 * Parent reports. Any staff member can read the parent-facing summary. The link is the parent's only credential, so
 * reading it needs the change opt-in (managers only, as on the web), and replacing it, which stops the old link
 * for the family, needs confirmation.
 */

const studentRecordId = z.guid().describe("Student record id from list_students.");

export const reportExecutors: Record<string, Executor> = {
  "report.replace_link": async (context, academy, input: { recordId: string }) => {
    const state = unwrap(await changeReportLinkAs(context.authority, { academyId: academy, recordId: input.recordId, action: "replace" }));
    audit(context, academy, "report.replace_link", input.recordId);
    return { studentRecordId: input.recordId, link: state.link, available: state.available };
  },
};

export function registerReportTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("get_parent_report", {
    title: "Read parent report", description: "Read exactly what the student's parents see on their report: latest activity, attendance totals and rate, recent sessions, announced results and lesson completion.",
    inputSchema: z.strictObject({ academyId, studentRecordId }), ...read,
  }, ({ academyId: id, studentRecordId: record }) => respond(async () => {
    const report = unwrap(await getStaffParentReportAs(authority, { academyId: academy(id), recordId: record }));
    return { report: { ...report, academy: { name: report.academy.name } } };
  }));

  if (!context.canEdit) return;

  server.registerTool("get_parent_report_link", {
    title: "Get parent report link", description: "Get the student's parent report link to send to their family (Owners, Head Admins and Admins). Anyone with the link can open the report; share it only with the family.",
    inputSchema: z.strictObject({ academyId, studentRecordId }), ...write({ ...lowRisk, idempotentHint: true }),
  }, ({ academyId: id, studentRecordId: record }) => respond(async () => {
    const target = academy(id);
    const state = unwrap(await getReportLinkAs(authority, { academyId: target, recordId: record }));
    audit(context, target, "report.read_link", record);
    return { studentRecordId: record, link: state.link, available: state.available };
  }));

  server.registerTool("prepare_replace_parent_report_link", {
    title: "Prepare to replace parent report link", description: "Preview replacing a student's parent report link (Owners, Head Admins and Admins). The current link stops working for the family immediately. Returns a confirmationId; nothing changes until confirm_action.",
    inputSchema: z.strictObject({ academyId, studentRecordId }), ...write(prepares),
  }, ({ academyId: id, studentRecordId: record }) => respond(async () => {
    const target = academy(id);
    // Checks role, record and year now, so a refusal comes before the confirmation.
    const [state, report] = await Promise.all([
      getReportLinkAs(authority, { academyId: target, recordId: record }).then(check),
      getStaffParentReportAs(authority, { academyId: target, recordId: record }).then(unwrap),
    ]);
    return context.pending.put("report.replace_link", target, { recordId: record }, {
      action: "Replace parent report link", academy: context.academy(id).name, student: report.student.name,
      currentLinkCreatedAt: state.data.link?.createdAt ?? null, effect: "The current link stops working; send the new link to the family.",
    });
  }));
}
