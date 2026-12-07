/** Absent for all academies; one academy's slug and a 1-based page when scoped. */
export type Scope = { slug: string; page: number } | undefined;

export function pageParam(value: string | string[] | undefined) {
  return typeof value === "string" && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1;
}

/** `?academy=` narrows a list page to one academy, which then pages with `?page=`. */
export function scopeParam({ academy, page }: Record<string, string | string[] | undefined>): Scope {
  return typeof academy === "string" && academy ? { slug: academy, page: pageParam(page) } : undefined;
}

/** My lessons settings from the query: the search, and Show all (`?show=all`). */
export function lessonListParams({ q, show }: Record<string, string | string[] | undefined>) {
  return { search: typeof q === "string" ? q.trim().slice(0, 100) : "", all: show === "all" };
}
