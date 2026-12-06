import { useState } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, BookOpen01Icon, Cancel01Icon, GridViewIcon, ListViewIcon, Search01Icon, SearchRemoveIcon } from "@hugeicons/core-free-icons";

import { Segmented } from "@/components/shared/segmented";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { COURSE_ROWS, CourseCard } from "@/modules/content/student-cards";
import { groupByField } from "@/modules/content/fields";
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
const STAGGER = "*:duration-300 *:ease-out *:animate-in *:fade-in *:slide-in-from-bottom-2 *:fill-mode-backwards motion-reduce:*:animate-none";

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
  const eligible = groups.flatMap(({ academy, items, fields }) => (items ?? []).filter((unit) => !started || HELD.includes(unit.access.status)).map((unit) => ({ unit, academy, fields })));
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
  const failed = groups.filter((entry) => entry.items === null);
  const allFailed = groups.length > 0 && failed.length === groups.length;
  const more = groups.filter((entry) => entry.hasMore);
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
  const filtering = Boolean(search.trim()) || statusFiltered || fieldFiltered;

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-4">
        {!started && <h1 className="text-2xl font-semibold tracking-tight">Discover</h1>}
        {/* Picking an academy reloads the list scoped to it, so its pages are complete; local view settings carry over. */}
        {academies && <AcademyFilter academies={academies} value={picked} query={query} />}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <InputGroup className="sm:max-w-xs">
          <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
          <InputGroupInput name="q" type="search" className="[&::-webkit-search-cancel-button]:appearance-none" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} aria-label="Search courses" placeholder="Search courses" />
          {search && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" className="text-muted-foreground hover:text-foreground" aria-label="Clear search" onClick={() => setSearch("")}>
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <div className="flex items-center justify-end gap-2">
          {started && (
            <Segmented label="Layout" value={layout} hideSelectedHint className="h-9" onChange={setView} options={[
              { value: "grid", hint: "Grid view", label: <HugeiconsIcon icon={GridViewIcon} strokeWidth={1.5} className="size-4" aria-hidden="true" /> },
              { value: "list", hint: "List view", label: <HugeiconsIcon icon={ListViewIcon} strokeWidth={1.5} className="size-4" aria-hidden="true" /> },
            ]} />
          )}
          <ViewSettings statuses={statuses} group={groupField || !isFieldGroup(group) ? group : "none"} fields={choices} selected={filters}
            onStatusesChange={setStatuses} onGroupChange={changeGroup} onFieldsChange={(fields) => reload({ fields })}
            onReset={() => { setStatuses([...UNIT_STATUSES]); setGroup("none"); if (fieldFiltered || isFieldGroup(group)) reload({ group: "none", fields: {} }); }} />
        </div>
      </div>
      {failed.length > 0 && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
          <AlertTitle>Could not load {failed.map((entry) => entry.academy.name).join(", ")}.</AlertTitle>
        </Alert>
      )}
      {courses.length === 0 ? (
        (!allFailed || filtering) && (
          <Empty className="min-h-56 rounded-xl border border-dashed bg-card/20 py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <HugeiconsIcon icon={filtering ? SearchRemoveIcon : BookOpen01Icon} strokeWidth={1.5} aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>{filtering ? "No matching courses" : "No courses to show"}</EmptyTitle>
            </EmptyHeader>
            {filtering && (
              <EmptyContent>
                <Button variant="outline" size="sm" onClick={() => { setSearch(""); setStatuses([...UNIT_STATUSES]); if (fieldFiltered) reload({ fields: {} }); }}>Clear filters</Button>
              </EmptyContent>
            )}
          </Empty>
        )
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.key} className="space-y-3">
              {section.title && (
                <div className="flex items-center gap-2">
                  <h2 dir="auto" className="font-heading text-base font-semibold tracking-tight">{section.title}</h2>
                  <Badge variant="secondary" className="tabular-nums">{section.items.length}</Badge>
                </div>
              )}
              <ul className={layout === "list" ? `${COURSE_ROWS} ${STAGGER}` : `grid gap-3 sm:grid-cols-2 xl:grid-cols-3 ${STAGGER}`}>
                {section.items.map(({ unit, academy, fields: choices }, index) => (
                  <li key={unit.id} style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }} className={layout === "list" ? "col-span-full grid grid-cols-subgrid" : "min-w-0"}>
                    <CourseCard unit={unit} slug={academy.slug} academyId={academy.id} academyName={academy.name} fields={choices} now={now} layout={layout} />
                  </li>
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
