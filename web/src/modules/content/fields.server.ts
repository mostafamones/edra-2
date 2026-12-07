import "@tanstack/react-start/server-only";
import { z } from "zod";
import { contentCaller, contentError, contentResult } from "./data";
import type { CatalogEntry, LessonField, LessonType } from "./fields";

/** Reads one flat catalog, sorted by name, with retired entries, which lessons may still show. Staff only, through RLS. */
async function readCatalog(academyId: string, table: "content_fields" | "content_types"): Promise<CatalogEntry[]> {
  const { db } = await contentCaller(academyId);
  const { data, error } = await db.from(table).select("id,name,retired_at").eq("academy_id", academyId).order("id");
  contentError(error);
  return (data ?? []).map(entry => ({ id: entry.id, name: entry.name, retired: entry.retired_at !== null }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
}
export const readLessonFields = (academyId: string): Promise<LessonField[]> => readCatalog(academyId, "content_fields");
export const readLessonTypes = (academyId: string): Promise<LessonType[]> => readCatalog(academyId, "content_types");

const name = z.string().trim().min(1).max(60);
/** Creates (with the caller's id, so a retry repeats harmlessly) or renames a field. Managers only. */
export async function saveLessonField(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), fieldId: z.guid(), name }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("save_content_field", { p_academy_id: input.academyId, p_field_id: input.fieldId, p_name: input.name });
    contentError(error);
  });
}

/** Retires a field. Lessons keep it until it is cleared. Managers only. */
export async function retireLessonField(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), fieldId: z.guid() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("retire_content_field", { p_academy_id: input.academyId, p_field_id: input.fieldId });
    contentError(error);
  });
}

/** Creates (with the caller's id, so a retry repeats harmlessly) or renames a type. Managers only. */
export async function saveLessonType(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), typeId: z.guid(), name }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("save_content_type", { p_academy_id: input.academyId, p_type_id: input.typeId, p_name: input.name });
    contentError(error);
  });
}

/** Retires a type. Lessons keep it until it is cleared. Managers only. */
export async function retireLessonType(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), typeId: z.guid() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("retire_content_type", { p_academy_id: input.academyId, p_type_id: input.typeId });
    contentError(error);
  });
}
