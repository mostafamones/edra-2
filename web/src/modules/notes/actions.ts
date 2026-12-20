import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { saveInput, source } from "./model";

const offset = z.number().int().nonnegative();
export const createNote = createServerFn({ method: "POST" }).validator(saveInput)
  .handler(async ({ data }) => (await import("./server")).saveNote(data));
export const noteStudents = createServerFn({ method: "POST" })
  .validator(z.object({ academyId: z.guid(), id: z.guid().optional(), search: z.string().max(100), offset }))
  .handler(async ({ data }) => (await import("./server")).findStudents(data));
export const listNotes = createServerFn({ method: "POST" }).validator(z.object({ source, offset }))
  .handler(async ({ data }) => (await import("./server")).readNotes(data.source, data.offset));
export const deleteNote = createServerFn({ method: "POST" }).validator(z.object({ academyId: z.guid(), id: z.guid() }))
  .handler(async ({ data }) => (await import("./server")).deleteNote(data));
