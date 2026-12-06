import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { COURSE_ROWS, CourseCard } from "@/modules/content/student-cards";
import { groupByField } from "@/modules/content/fields";
import { useState } from "react";
import { usePathname, useRouter } from "@/lib/navigation";

import type { StudentAcademyAccess } from "@/modules/students";
import type { readMyUnits, Scope } from "../data";
import { Pager } from "./pager";
import { UNIT_STATUSES, unitStatus, type UnitStatus } from "../started";
import { AcademyFilter } from "./academy-filter";
import { ViewSettings } from "./view-settings";
import { formatFields, isFieldGroup, type FieldFilters } from "../params";


// Discover shows all eligible releases; My courses is limited to current and expired grants.
const HELD = ["active", "expired"];

export function UnitsList({ started, search: initialSearch, scope, initialView, initialStatuses, initialGroup, fields: filters = {}, groups, now, academies }: {
  started: boolean; search: string; scope?: Scope; initialView: "grid" | "list"; initialStatuses: UnitStatus[]; initialGroup: string; fields?: FieldFilters; groups: Awaited<ReturnType<typeof readMyUnits>>; now: number; academies?: { slug: string; name: string; access?: StudentAcademyAccess }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [view, setView] = useState(initialView);
  const [search, setSearch] = useState(initialSearch);
  const picked = scope?.slug;
  const [statuses, setStatuses] = useState(initialStatuses);
  const [group, setGroup] = useState(initialGroup);
  // Back and Forward change the URL without remounting; follow its grouping.
  const [urlGroup, setUrlGroup] = useState(initialGroup);
  if (urlGroup !== initialGroup) { setUrlGroup(initialGroup); setGroup(initialGroup); }
  // Unit field choices come from the selected academy's list, computed by the server before its field filters.
  const choices = picked ? groups[0]?.fields ?? [] : [];
  const groupField = picked && isFieldGroup(group) ? choices.find((field) => field.id === group) : undefined;
  const fieldFiltered = picked !== undefined && Object.keys(filters).length > 0;
  const eligible = groups.flatMap(({ academy, items }) => (items ?? []).filter((unit) => !started || HELD.includes(unit.access.status)).map((unit) => ({ unit, academy })));
  const statusFiltered = statuses.length !== UNIT_STATUSES.length;
  const courses = eligible.filter(({ unit }) => statuses.includes(unitStatus(unit, now)) && unit.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
    .sort((a, b) => {
      const aExpiry = a.unit.access.expiresAt;
      const bExpiry = b.unit.access.expiresAt;
      if (aExpiry && bExpiry) return Date.parse(aExpiry) - Date.parse(bExpiry) || b.unit.publishedAt.localeCompare(a.unit.publishedAt);
      if (aExpiry) return -1;
      if (bExpiry) return 1;
      return b.unit.publishedAt.localeCompare(a.unit.publishedAt);
    });
  const failed = groups.filter((group) => group.items === null);
  const more = groups.filter((group) => group.hasMore);
  const title = started ? "My courses" : "Discover";
  const layout = started ? view : "grid";
  // Settings survive the search, paging, and each other.
  const settings = { ...(layout === "list" && { view: "list" }), ...(picked && { academy: picked }), ...(group !== "none" && { group }), ...(statusFiltered && { status: statuses.join(",") || "none" }), ...(fieldFiltered && { fields: formatFields(filters) }) };
  const query = { ...(search && { q: search }), ...settings };
  // Field filters and field grouping are applied by the server before paging, so changing them reloads from the first page.
  function reload(next: { group?: string; fields?: FieldFilters }) {
    const params = new URLSearchParams({ ...query });
    params.delete("page");
    const nextGroup = next.group ?? group;
    if (nextGroup === "none") params.delete("group"); else params.set("group", nextGroup);
    const value = formatFields(next.fields ?? filters);
    if (value) params.set("fields", value); else params.delete("fields");
    router.push(`${pathname}?${params}`);
  }
  function changeGroup(next: string) {
    setGroup(next);
    if (isFieldGroup(next) || isFieldGroup(group)) reload({ group: next });
  }
  const sections = groupField
    ? groupByField(courses, groupField, ({ unit }) => unit.fields, groupField.id).map(({ key, label, units }) => ({ key, title: label, items: units }))
    : group === "none" || isFieldGroup(group) ? [{ key: "all", title: "", items: courses }] : group === "status"
    ? UNIT_STATUSES.map((status) => ({ key: status, title: status[0].toUpperCase() + status.slice(1), items: courses.filter(({ unit }) => unitStatus(unit, now) === status) })).filter((section) => section.items.length)
    : Array.from(new Map(courses.map(({ academy }) => [academy.id, academy.name])).entries()).map(([id, name]) => ({ key: id, title: name, items: courses.filter(({ academy }) => academy.id === id) }));

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {/* Picking an academy reloads the list scoped to it, so its pages are complete; local view settings carry over. */}
        {academies && <AcademyFilter academies={academies} value={picked} query={query} />}
        <div className="flex w-full gap-2 sm:w-auto">
          <ViewSettings layout={started ? layout : undefined} statuses={statuses} group={groupField || !isFieldGroup(group) ? group : "none"} fields={choices} selected={filters}
            onLayoutChange={setView} onStatusesChange={setStatuses} onGroupChange={changeGroup} onFieldsChange={(fields) => reload({ fields })} />
          <div className="min-w-0 flex-1 sm:w-80">
            <InputGroup>
              <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
              <InputGroupInput name="q" type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} aria-label="Search courses" placeholder="Search" />
            </InputGroup>
          </div>
        </div>
      </div>
      {failed.length > 0 && <Alert><AlertTitle>Could not load {failed.map((group) => group.academy.name).join(", ")}.</AlertTitle></Alert>}
      {courses.length === 0 ? (
        <Empty className="rounded-xl border border-dashed py-16">
          <EmptyHeader><EmptyTitle>{search || statusFiltered || fieldFiltered ? "No matching courses" : "No courses to show"}</EmptyTitle></EmptyHeader>
          {(search || statusFiltered || fieldFiltered) && <Button variant="outline" onClick={() => { setSearch(""); setStatuses([...UNIT_STATUSES]); if (fieldFiltered) reload({ fields: {} }); }}>Clear filters</Button>}
        </Empty>
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.key} className="space-y-3">
              {section.title && <h2 className="px-3 text-xs font-medium text-muted-foreground">{section.title}</h2>}
              <ul className={layout === "list" ? COURSE_ROWS : "grid gap-5 md:grid-cols-2 xl:grid-cols-3"}>
                {section.items.map(({ unit, academy }) => (
                  <li key={unit.id} className={layout === "list" ? "col-span-full grid grid-cols-subgrid" : undefined}><CourseCard unit={unit} slug={academy.slug} academyName={academy.name} now={now} layout={layout} /></li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {scope && <Pager page={scope.page} hasMore={more.length > 0} query={query} />}
      {!scope && more.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {more.map(({ academy }) => <Button key={academy.id} variant="outline" size="sm" asChild><Link href={`?${new URLSearchParams({ ...query, academy: academy.slug })}`}>More in {academy.name}</Link></Button>)}
        </div>
      )}
    </main>
  );
}
