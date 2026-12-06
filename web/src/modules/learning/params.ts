import { UNIT_STATUSES, type UnitStatus } from "./started";

/** Absent for all academies; one academy's slug and a 1-based page when scoped. */
export type Scope = { slug: string; page: number } | undefined;

export function pageParam(value: string | string[] | undefined) {
  return typeof value === "string" && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1;
}

/** `?academy=` narrows a list page to one academy, which then pages with `?page=`. */
export function scopeParam({ academy, page }: Record<string, string | string[] | undefined>): Scope {
  return typeof academy === "string" && academy ? { slug: academy, page: pageParam(page) } : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Unit field filters as `?fields=<field>:<option>.<option>,<field>:<option>`; anything malformed is dropped. */
export type FieldFilters = Record<string, string[]>;
export function fieldsParam(value: string | string[] | undefined): FieldFilters {
  if (typeof value !== "string") return {};
  const entries = value.split(",").slice(0, 20).flatMap((part) => {
    const [field, options = ""] = part.split(":");
    const ids = [...new Set(options.split(".").filter((id) => UUID.test(id)))].slice(0, 100);
    return UUID.test(field) && ids.length > 0 ? [[field.toLowerCase(), ids.map((id) => id.toLowerCase())] as const] : [];
  });
  return Object.fromEntries(entries);
}
export const formatFields = (filters: FieldFilters) => Object.entries(filters).filter(([, ids]) => ids.length > 0).map(([field, ids]) => `${field}:${ids.join(".")}`).join(",");
/** A unit field's id when the list is grouped by that field. */
export const isFieldGroup = (group: string) => UUID.test(group);

/** Course list settings from the query: search, layout, which statuses show, grouping (also by a unit field's id) and unit field filters. */
export function unitListParams({ q, view, status, group, fields }: Record<string, string | string[] | undefined>) {
  const selected = typeof status === "string" ? UNIT_STATUSES.filter((value): value is UnitStatus => status.split(",").includes(value)) : [...UNIT_STATUSES];
  const grouping = group === "academy" || group === "status" || (typeof group === "string" && isFieldGroup(group)) ? group.toLowerCase() : "none";
  return {
    search: typeof q === "string" ? q.trim().slice(0, 100) : "",
    view: view === "list" ? "list" as const : "grid" as const,
    statuses: selected,
    group: grouping,
    fields: fieldsParam(fields),
  };
}
