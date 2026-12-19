import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type * as Server from "./server";
import type * as Student from "./student.server";

/**
 * Browser entry points: one declared server function per operation. Each passes its one input object to the domain
 * operation, which validates it and runs as the caller; the database rechecks authority. Parent operations keep the
 * report secret in the POST body, out of URLs, request logs and analytics. Every server function also passes the
 * application's CSRF middleware (src/start.ts).
 */
const input = z.object({ value: z.unknown() });
const server = () => import("./server");
const student = () => import("./student.server");

type S = typeof Server;
type In<K extends keyof S> = Parameters<S[K]>[0];
type Out<K extends keyof S> = Promise<Awaited<ReturnType<S[K]>>>;

// Staff (cookie session).
const contextFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).getStaffContext(data.value));
const listFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).listAnnouncements(data.value));
const getFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).getAnnouncement(data.value));
const searchFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).searchAudience(data.value));
const previewFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).previewAudience(data.value));
const reactorsFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).listReactors(data.value));
const unreadFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).unreadCount(data.value));
const scopeFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).getScope(data.value));
const prefillFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).classPrefill(data.value));
const recordsFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).searchRecords(data.value));
const saveFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).saveAnnouncement(data.value));
const cancelFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).cancelSchedule(data.value));
const deleteFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).deleteAnnouncement(data.value));
const correctFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).correctAnnouncement(data.value));
const withdrawFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).withdrawAnnouncement(data.value));
const readFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).markRead(data.value));
const reactFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).setReaction(data.value));
const setScopeFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).setScope(data.value));

export const fetchStaffContext = (value: In<"getStaffContext">) => contextFn({ data: { value } }) as Out<"getStaffContext">;
export const fetchAnnouncements = (value: In<"listAnnouncements">) => listFn({ data: { value } }) as Out<"listAnnouncements">;
export const fetchAnnouncement = (value: In<"getAnnouncement">) => getFn({ data: { value } }) as Out<"getAnnouncement">;
export const fetchAudienceOptions = (value: In<"searchAudience">) => searchFn({ data: { value } }) as Out<"searchAudience">;
export const fetchAudienceCounts = (value: In<"previewAudience">) => previewFn({ data: { value } }) as Out<"previewAudience">;
export const fetchReactors = (value: In<"listReactors">) => reactorsFn({ data: { value } }) as Out<"listReactors">;
export const fetchUnread = (value: In<"unreadCount">) => unreadFn({ data: { value } }) as Out<"unreadCount">;
export const fetchScope = (value: In<"getScope">) => scopeFn({ data: { value } }) as Out<"getScope">;
export const fetchClassPrefill = (value: In<"classPrefill">) => prefillFn({ data: { value } }) as Out<"classPrefill">;
export const fetchRecordOptions = (value: In<"searchRecords">) => recordsFn({ data: { value } }) as Out<"searchRecords">;
export const saveAnnouncement = (value: In<"saveAnnouncement">) => saveFn({ data: { value } }) as Out<"saveAnnouncement">;
export const cancelAnnouncementSchedule = (value: In<"cancelSchedule">) => cancelFn({ data: { value } }) as Out<"cancelSchedule">;
export const deleteAnnouncement = (value: In<"deleteAnnouncement">) => deleteFn({ data: { value } }) as Out<"deleteAnnouncement">;
export const correctAnnouncement = (value: In<"correctAnnouncement">) => correctFn({ data: { value } }) as Out<"correctAnnouncement">;
export const withdrawAnnouncement = (value: In<"withdrawAnnouncement">) => withdrawFn({ data: { value } }) as Out<"withdrawAnnouncement">;
export const markAnnouncementRead = (value: In<"markRead">) => readFn({ data: { value } }) as Out<"markRead">;
export const reactToAnnouncement = (value: In<"setReaction">) => reactFn({ data: { value } }) as Out<"setReaction">;
export const saveScope = (value: In<"setScope">) => setScopeFn({ data: { value } }) as Out<"setScope">;

// Students (cookie session; the student's own records only).
type T = typeof Student;
const notesFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await student()).loadStudentNotes(data.value, true));
const openFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await student()).openStudentNote(data.value));
const studentReactFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await student()).reactStudentNote(data.value));
const studentUnreadFn = createServerFn({ method: "GET" }).handler(async () => (await student()).studentUnread());
export const fetchStudentNotes = (value: Parameters<T["loadStudentNotes"]>[0]) => notesFn({ data: { value } }) as Promise<Awaited<ReturnType<T["loadStudentNotes"]>>>;
export const openStudentNote = (value: { academySlug: string; id: string }) => openFn({ data: { value } }) as Promise<Awaited<ReturnType<T["openStudentNote"]>>>;
export const reactStudentNote = (value: { academySlug: string; id: string; emoji: string | null }) => studentReactFn({ data: { value } }) as Promise<Awaited<ReturnType<T["reactStudentNote"]>>>;
export const fetchStudentUnread = () => studentUnreadFn() as Promise<number>;

// Parents (private report secret) and the read-only staff report preview.
const parentListFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).listParentAnnouncements(data.value));
const parentOpenFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).openParentAnnouncement(data.value));
const parentReactFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).setParentReaction(data.value));
const previewListFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).listPreviewAnnouncements(data.value));
const previewOpenFn = createServerFn({ method: "POST" }).validator(input).handler(async ({ data }) => (await server()).openPreviewAnnouncement(data.value));
export const fetchParentNotes = (value: { token: string; cursor?: { before: string; beforeId: string } | null; limit?: number }) =>
  parentListFn({ data: { value } }) as Out<"listParentAnnouncements">;
export const openParentNote = (value: { token: string; id: string }) => parentOpenFn({ data: { value } }) as Out<"openParentAnnouncement">;
export const reactParentNote = (value: { token: string; id: string; emoji: string | null }) => parentReactFn({ data: { value } }) as Out<"setParentReaction">;
export const fetchPreviewNotes = (value: { academyId: string; recordId: string; cursor?: { before: string; beforeId: string } | null; limit?: number }) =>
  previewListFn({ data: { value } }) as Out<"listPreviewAnnouncements">;
export const openPreviewNote = (value: { academyId: string; recordId: string; id: string }) =>
  previewOpenFn({ data: { value } }) as Out<"openPreviewAnnouncement">;
