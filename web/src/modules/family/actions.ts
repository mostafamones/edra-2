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

type Result<K extends keyof typeof Server> = Promise<Awaited<ReturnType<Fn<K>>>>;
export const fetchParentReport = (token: string) => loadPublicReport({ data: { args: [token] } }) as Result<"getParentReport">;
export const fetchParentReportPage = (token: string, page: { before: string; beforeId: string }) => loadPublicPage({ data: { args: [token, page] } }) as Result<"getParentReportAttendance">;
export const fetchStaffParentReport = (academyId: string, recordId: string) => loadStaffReport({ data: { args: [{ academyId, recordId }] } }) as Result<"getStaffParentReport">;
export const fetchStaffParentReportPage = (academyId: string, recordId: string, page: { before: string; beforeId: string }) =>
  loadStaffPage({ data: { args: [{ academyId, recordId }, page] } }) as Result<"getStaffParentReportAttendance">;
export const fetchReportLink = (academyId: string, recordId: string) => loadLink({ data: { args: [{ academyId, recordId }] } }) as Result<"getReportLink">;
export const updateReportLink = (academyId: string, recordId: string, action: "replace") =>
  changeLink({ data: { args: [{ academyId, recordId, action }] } }) as Result<"changeReportLink">;

const loadMessages = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./messages.server")).listMessages(data.args[0]));
const retry = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./messages.server")).retryMessage(data.args[0]));

const loadCounts = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./messages.server")).getMessageCounts(data.args[0]));

type Messages = typeof import("./messages.server");
type MessageResult<K extends keyof Messages> = Promise<Awaited<ReturnType<Messages[K]>>>;
export const fetchMessages = (academyId: string, cursor: { before: string; beforeId: string } | null) =>
  loadMessages({ data: { args: [{ academyId, cursor }] } }) as MessageResult<"listMessages">;
export const fetchMessageCounts = (academyId: string) => loadCounts({ data: { args: [academyId] } }) as MessageResult<"getMessageCounts">;
export const retryParentMessage = (academyId: string, messageId: string) => retry({ data: { args: [{ academyId, messageId }] } }) as MessageResult<"retryMessage">;

const loadSettings = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).getMessageSettings(data.args[0]));
// Credentials travel only in this POST body, straight to the server and on to Vault.
const connect = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).connectSender(data.args[0]));
const disconnect = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).disconnectSender(data.args[0]));
const update = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).updateSender(data.args[0]));
const loadTemplates = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).listAccountTemplates(data.args[0]));
const choose = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).chooseTemplate(data.args[0]));
const wording = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).chooseWording(data.args[0]));
const check = createServerFn({ method: "POST" }).validator(call)
  .handler(async ({ data }) => (await import("./sender.server")).checkSenderNow(data.args[0]));

type Senders = typeof import("./sender.server");
type SenderResult<K extends keyof Senders> = Promise<Awaited<ReturnType<Senders[K]>>>;
export type ConnectFields = { phoneNumberId: string; businessAccountId: string; accessToken: string; appSecret: string };
export type SenderChange = { provider?: "edra" | "own"; language?: "ar" | "en"; directSend?: boolean };
export type TemplateSelection = { edraOption: number } | { own: { name: string; language: string } };
export const fetchMessageSettings = (academyId: string) => loadSettings({ data: { args: [academyId] } }) as SenderResult<"getMessageSettings">;
export const connectParentSender = (academyId: string, fields: ConnectFields) => connect({ data: { args: [{ academyId, ...fields }] } }) as SenderResult<"connectSender">;
export const disconnectParentSender = (academyId: string) => disconnect({ data: { args: [academyId] } }) as SenderResult<"disconnectSender">;
export const updateParentSender = (academyId: string, change: SenderChange) => update({ data: { args: [{ academyId, ...change }] } }) as SenderResult<"updateSender">;
export const fetchAccountTemplates = (academyId: string) => loadTemplates({ data: { args: [academyId] } }) as SenderResult<"listAccountTemplates">;
export const chooseParentTemplate = (academyId: string, kind: string, selection: TemplateSelection) =>
  choose({ data: { args: [{ academyId, kind, ...selection }] } }) as SenderResult<"chooseTemplate">;
export const chooseParentWording = (academyId: string, set: "attendance" | "results" | "recovery", option: number) =>
  wording({ data: { args: [{ academyId, set, option }] } }) as SenderResult<"chooseWording">;
export const checkParentSender = (academyId: string) => check({ data: { args: [academyId] } }) as SenderResult<"checkSenderNow">;
