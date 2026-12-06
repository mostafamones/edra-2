import "@tanstack/react-start/server-only";
import { z } from "zod";
import { contentCaller, contentError, contentResult } from "./data";
import type { UnitField, UnitType } from "./fields";

/** The academy's unit field catalog with retired entries, which units may still show. Staff only, through RLS. */
export async function readUnitFields(academyId: string): Promise<UnitField[]> {
  const { db } = await contentCaller(academyId);
  const [fields, options] = await Promise.all([
    db.from("content_fields").select("id,name,retired_at").eq("academy_id", academyId).order("id"),
    db.from("content_field_options").select("id,field_id,name,retired_at").eq("academy_id", academyId).order("id"),
  ]);
  contentError(fields.error); contentError(options.error);
  const byName = (a: { name: string; id: string }, b: { name: string; id: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id);
  return (fields.data ?? []).map(field => ({
    id: field.id, name: field.name, retired: field.retired_at !== null,
    options: (options.data ?? []).filter(option => option.field_id === field.id).map(option => ({ id: option.id, name: option.name, retired: option.retired_at !== null })).sort(byName),
  })).sort(byName);
}

const name = z.string().trim().min(1).max(60);
const saveInput = z.object({ academyId: z.guid(), fieldId: z.guid(), optionId: z.guid().optional(), name });
/** Creates (with the caller's id, so a retry repeats harmlessly) or renames a field, or one of its options. Managers only. */
export async function saveUnitField(value: unknown) {
  return contentResult(async () => {
    const input = saveInput.parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = input.optionId
      ? await db.rpc("save_content_field_option", { p_academy_id: input.academyId, p_field_id: input.fieldId, p_option_id: input.optionId, p_name: input.name })
      : await db.rpc("save_content_field", { p_academy_id: input.academyId, p_field_id: input.fieldId, p_name: input.name });
    contentError(error);
  });
}

/** Retires a field, or one of its options. Units keep what they already use. Managers only. */
export async function retireUnitField(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), fieldId: z.guid(), optionId: z.guid().optional() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("retire_content_field", { p_academy_id: input.academyId, p_field_id: input.fieldId, ...(input.optionId && { p_option_id: input.optionId }) });
    contentError(error);
  });
}

/** The academy's unit type catalog with retired types, which units may still show. Staff only, through RLS. */
export async function readUnitTypes(academyId: string): Promise<UnitType[]> {
  const { db } = await contentCaller(academyId);
  const { data, error } = await db.from("content_types").select("id,name,retired_at").eq("academy_id", academyId).order("id");
  contentError(error);
  return (data ?? []).map(type => ({ id: type.id, name: type.name, retired: type.retired_at !== null }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.id.localeCompare(b.id));
}

/** Creates (with the caller's id, so a retry repeats harmlessly) or renames a type. Managers only. */
export async function saveUnitType(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), typeId: z.guid(), name }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("save_content_type", { p_academy_id: input.academyId, p_type_id: input.typeId, p_name: input.name });
    contentError(error);
  });
}

/** Retires a type. Units keep it until it is cleared. Managers only. */
export async function retireUnitType(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), typeId: z.guid() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("retire_content_type", { p_academy_id: input.academyId, p_type_id: input.typeId });
    contentError(error);
  });
}
