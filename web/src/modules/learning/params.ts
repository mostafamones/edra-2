import { listStatuses } from "./started";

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
/** Lesson field filters as `?fields=<field>,<field>`, keeping lessons with any of them; anything malformed is dropped. */
export type FieldFilters = string[];
export function fieldsParam(value: string | string[] | undefined): FieldFilters {
  if (typeof value !== "string") return [];
  return [...new Set(value.split(",").filter((id) => UUID.test(id)).map((id) => id.toLowerCase()))].slice(0, 100);
}
export const formatFields = (filters: FieldFilters) => filters.join(",");
/** Grouping by lesson field reloads the list, since the server groups before paging. */
export const isFieldGroup = (group: string) => group === "field";

/** Course list settings from the query: search, layout, which statuses show, grouping and lesson field filters. */
export function lessonListParams({ q, view, status, group, fields }: Record<string, string | string[] | undefined>, started = true) {
  const options = listStatuses(started);
  const selected = typeof status === "string" ? options.filter((value) => status.split(",").includes(value)) : [...options];
  const grouping = group === "academy" || group === "status" || group === "field" ? group : "none";
  return {
    search: typeof q === "string" ? q.trim().slice(0, 100) : "",
    view: view === "list" ? "list" as const : "grid" as const,
    statuses: selected,
    group: grouping,
    fields: fieldsParam(fields),
  };
}
