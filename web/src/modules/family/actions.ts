import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type * as Server from "./report.server";

const call = z.object({ args: z.array(z.unknown()).max(2) });
type Fn<K extends keyof typeof Server> = (typeof Server)[K];

// POST keeps the report secret in the body, out of URLs and request logs.
const loadPublicReport = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).getParentReport(data.args[0]));
const loadPublicPage = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).getParentReportAttendance(data.args[0], data.args[1]));
const loadStaffReport = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).getStaffParentReport(data.args[0]));
const loadStaffPage = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).getStaffParentReportAttendance(data.args[0], data.args[1]));
const loadLink = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).getReportLink(data.args[0]));
const changeLink = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).changeReportLink(data.args[0]));
const loadConsent = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).getParentConsent(data.args[0]));
const saveConsent = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./report.server")).setParentConsent(data.args[0]));

type Result<K extends keyof typeof Server> = Promise<Awaited<ReturnType<Fn<K>>>>;
export const fetchParentReport = (token: string) => loadPublicReport({ data: { args: [token] } }) as Result<"getParentReport">;
export const fetchParentReportPage = (token: string, page: { before: string; beforeId: string }) => loadPublicPage({ data: { args: [token, page] } }) as Result<"getParentReportAttendance">;
export const fetchStaffParentReport = (academyId: string, recordId: string) => loadStaffReport({ data: { args: [{ academyId, recordId }] } }) as Result<"getStaffParentReport">;
export const fetchStaffParentReportPage = (academyId: string, recordId: string, page: { before: string; beforeId: string }) =>
  loadStaffPage({ data: { args: [{ academyId, recordId }, page] } }) as Result<"getStaffParentReportAttendance">;
export const fetchReportLink = (academyId: string, recordId: string) => loadLink({ data: { args: [{ academyId, recordId }] } }) as Result<"getReportLink">;
export const updateReportLink = (academyId: string, recordId: string, action: "create" | "replace" | "revoke") =>
  changeLink({ data: { args: [{ academyId, recordId, action }] } }) as Result<"changeReportLink">;
export const fetchParentConsent = (academyId: string, recordId: string) => loadConsent({ data: { args: [{ academyId, recordId }] } }) as Result<"getParentConsent">;
export const updateParentConsent = (academyId: string, recordId: string, optedIn: boolean) =>
  saveConsent({ data: { args: [{ academyId, recordId, optedIn }] } }) as Result<"setParentConsent">;

