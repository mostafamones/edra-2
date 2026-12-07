import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

type Server = typeof import("./replacements.server");
type Result<K extends keyof Server> = Promise<Awaited<ReturnType<Server[K]>>>;
const call = z.object({ args: z.tuple([z.unknown()]) });

const list = createServerFn({ method: "POST" }).validator(call).handler(async ({ data }) => (await import("./replacements.server")).listReplacements(data.args[0]));
const candidates = createServerFn({ method: "POST" }).validator(call).handler(async ({ data }) => (await import("./replacements.server")).listCandidates(data.args[0]));
const record = createServerFn({ method: "POST" }).validator(call).handler(async ({ data }) => (await import("./replacements.server")).recordReplacement(data.args[0]));

export const replacementsQueryKey = (academyId: string, sessionId: string) => ["attendance", academyId, "replacements", sessionId] as const;
export const fetchReplacements = (academyId: string, sessionId: string) => list({ data: { args: [{ academyId, sessionId }] } }) as Result<"listReplacements">;
export const fetchReplacementCandidates = (academyId: string, sessionId: string, recordId: string) =>
  candidates({ data: { args: [{ academyId, sessionId, recordId }] } }) as Result<"listCandidates">;
export const saveReplacement = (input: { academyId: string; sessionId: string; recordId: string; originalSessionId: string; lessonIds: string[]; key: string }) =>
  record({ data: { args: [input] } }) as Result<"recordReplacement">;
