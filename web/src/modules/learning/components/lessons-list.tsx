import { useState } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, BookOpen01Icon, Cancel01Icon, GridViewIcon, ListViewIcon, Search01Icon, SearchRemoveIcon } from "@hugeicons/core-free-icons";

import { Segmented } from "@/components/shared/segmented";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { COURSE_ROWS, CourseCard, StoreCard } from "@/modules/content/student-cards";
import { groupByField } from "@/modules/content/fields";
import { usePathname, useRouter } from "@/lib/navigation";

import type { StudentAcademyAccess } from "@/modules/students";
import type { readMyLessons, Scope } from "../data";
import { Pager } from "./pager";
import { listStatuses, purchaseStatus, STATUS_LABELS, lessonStatus, type ListStatus } from "../started";
import { Rail } from "./rail";
import { AcademyFilter } from "./academy-filter";
import { ViewSettings } from "./view-settings";
import { formatFields, isFieldGroup, type FieldFilters } from "../params";

// Show all lists every eligible release; My lessons is limited to current and expired grants.
const HELD = ["active", "expired"];
// The Just published row: the newest release and the ones before it.
const LATEST = 7;
const PER_ACADEMY = 10;
const STAGGER = "*:duration-300 *:ease-out *:animate-in *:fade-in *:slide-in-from-bottom-2 *:fill-mode-backwards motion-reduce:*:animate-none";

export function LessonsList({ started, search: initialSearch, scope, initialView, initialStatuses, initialGroup, fields: filters = [], groups, now, academies }: {
  started: boolean; search: string; scope?: Scope; initialView: "grid" | "list"; initialStatuses: ListStatus[]; initialGroup: string; fields?: FieldFilters; groups: Awaited<ReturnType<typeof readMyLessons>>; now: number; academies?: { slug: string; name: string; access?: StudentAcademyAccess }[];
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
  // Lesson field choices come from the selected academy's list, computed by the server before its field filters.
  const choices = picked ? groups[0]?.fields ?? [] : [];
  const groupField = picked !== undefined && isFieldGroup(group) && choices.length > 0;
  const fieldFiltered = picked !== undefined && filters.length > 0;
  const eligible = groups.flatMap(({ academy, items }) => (items ?? []).filter((lesson) => !started || HELD.includes(lesson.access.status)).map((lesson) => ({ lesson, academy })));
  const options = listStatuses(started);
  // My lessons filters by progress; Show all is a marketplace, so by purchase.
  const statusOf = (lesson: (typeof eligible)[number]["lesson"]): ListStatus => started ? lessonStatus(lesson, now) : purchaseStatus(lesson);
  const statusFiltered = statuses.length !== options.length;
  const newest = (a: (typeof eligible)[number], b: (typeof eligible)[number]) => b.lesson.publishedAt.localeCompare(a.lesson.publishedAt);
  const courses = eligible.filter(({ lesson }) => statuses.includes(statusOf(lesson)) && lesson.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
    .sort((a, b) => {
      if (!started) return newest(a, b);
      const aExpiry = a.lesson.access.expiresAt;
      const bExpiry = b.lesson.access.expiresAt;
      if (aExpiry && bExpiry) return Date.parse(aExpiry) - Date.parse(bExpiry) || b.lesson.publishedAt.localeCompare(a.lesson.publishedAt);
      if (aExpiry) return -1;
      if (bExpiry) return 1;
      return b.lesson.publishedAt.localeCompare(a.lesson.publishedAt);
    });
  const failed = groups.filter((entry) => entry.items === null);
  const allFailed = groups.length > 0 && failed.length === groups.length;
  const more = groups.filter((entry) => entry.hasMore);
  const layout = started ? view : "grid";
  // Settings survive the search, paging, and each other.
  const settings = { ...(!started && { show: "all" }), ...(layout === "list" && { view: "list" }), ...(picked && { academy: picked }), ...(group !== "none" && { group }), ...(statusFiltered && { status: statuses.join(",") || "none" }), ...(fieldFiltered && { fields: formatFields(filters) }) };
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
  // Statuses differ between the two lists, so switching keeps only the search and academy.
  function showAll(all: boolean) {
    const params = new URLSearchParams({ ...(search && { q: search }), ...(picked && { academy: picked }), ...(all && { show: "all" }) });
    router.push(params.size ? `${pathname}?${params}` : pathname);
  }
  function changeGroup(next: string) {
    setGroup(next);
    if (isFieldGroup(next) || isFieldGroup(group)) reload({ group: next });
  }
  const sections = groupField
    ? groupByField(courses, choices, ({ lesson }) => lesson.field?.id).map(({ key, label, lessons }) => ({ key, title: label, items: lessons }))
    : group === "none" || isFieldGroup(group) ? [{ key: "all", title: "", items: courses }] : group === "status"
    ? options.map((status) => ({ key: status, title: STATUS_LABELS[status], items: courses.filter(({ lesson }) => statusOf(lesson) === status) })).filter((section) => section.items.length)
    : Array.from(new Map(courses.map(({ academy }) => [academy.id, academy.name])).entries()).map(([id, name]) => ({ key: id, title: name, items: courses.filter(({ academy }) => academy.id === id) }));
  const filtering = Boolean(search.trim()) || statusFiltered || fieldFiltered;
  function resetView() {
    setStatuses([...options]); setGroup("none");
    if (fieldFiltered || isFieldGroup(group)) reload({ group: "none", fields: [] });
  }
  // Show all's storefront rows sit above the full list on its first page; searching shows just the list.
  const storefront = !started && (scope?.page ?? 1) === 1 && !search.trim() && eligible.length > 0;
  const latest = [...eligible].sort(newest).slice(0, LATEST);
  const shelves = picked ? [] : groups.flatMap(({ academy, items }) => items?.length ? [{ academy, items: [...items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, PER_ACADEMY) }] : []);
  function showLatest() {
    setSearch(""); resetView();
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("all-lessons")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }
  const card = (lesson: (typeof eligible)[number]["lesson"], academy: (typeof eligible)[number]["academy"], shape: "grid" | "list" = "grid") => started
    ? <CourseCard lesson={lesson} slug={academy.slug} academyId={academy.id} academyName={academy.name} now={now} layout={shape} />
    : <StoreCard lesson={lesson} slug={academy.slug} academyId={academy.id} academyName={academy.name} now={now} />;

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-4">
        {/* Picking an academy reloads the list scoped to it, so its pages are complete; local view settings carry over. */}
        {academies && <AcademyFilter academies={academies} value={picked} query={query} />}
      </div>
      {storefront && (
        <div className="space-y-8">
          <Rail title="Just published" viewAll={<Button variant="ghost" size="sm" onClick={showLatest}>View all</Button>}>
            {latest.map(({ lesson, academy }) => <li key={lesson.id}>{card(lesson, academy)}</li>)}
          </Rail>
          {/* One academy's row would repeat Just published. */}
          {shelves.length > 1 && shelves.map(({ academy, items }) => (
            <Rail key={academy.id} title={academy.name} viewAll={<Button variant="ghost" size="sm" asChild><Link href={`?${new URLSearchParams({ ...query, academy: academy.slug })}#all-lessons`}>View all</Link></Button>}>
              {items.map((lesson) => <li key={lesson.id}>{card(lesson, academy)}</li>)}
            </Rail>
          ))}
        </div>
      )}
      {storefront && <h2 id="all-lessons" className="scroll-mt-20 font-heading text-base font-semibold tracking-tight">All lessons</h2>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <InputGroup className="sm:max-w-xs">
          <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
          <InputGroupInput name="q" type="search" className="[&::-webkit-search-cancel-button]:appearance-none" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} aria-label="Search lessons" placeholder="Search lessons" />
          {search && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" className="text-muted-foreground hover:text-foreground" aria-label="Clear search" onClick={() => setSearch("")}>
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <div className="flex items-center justify-end gap-2">
          <Label className="me-1 gap-2 text-sm font-normal"><Switch checked={!started} onCheckedChange={showAll} />Show all</Label>
          {started && (
            <Segmented label="Layout" value={layout} hideSelectedHint className="h-9" onChange={setView} options={[
              { value: "grid", hint: "Grid view", label: <HugeiconsIcon icon={GridViewIcon} strokeWidth={1.5} className="size-4" aria-hidden="true" /> },
              { value: "list", hint: "List view", label: <HugeiconsIcon icon={ListViewIcon} strokeWidth={1.5} className="size-4" aria-hidden="true" /> },
            ]} />
          )}
          <ViewSettings statuses={statuses} options={options} group={groupField || !isFieldGroup(group) ? group : "none"} fields={choices} selected={filters}
            onStatusesChange={setStatuses} onGroupChange={changeGroup} onFieldsChange={(fields) => reload({ fields })}
            onReset={resetView} />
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
              <EmptyTitle>{filtering ? "No matching lessons" : "No lessons to show"}</EmptyTitle>
            </EmptyHeader>
            {filtering && (
              <EmptyContent>
                <Button variant="outline" size="sm" onClick={() => { setSearch(""); setStatuses([...options]); if (fieldFiltered) reload({ fields: [] }); }}>Clear filters</Button>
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
                {section.items.map(({ lesson, academy }, index) => (
                  <li key={lesson.id} style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }} className={layout === "list" ? "col-span-full grid grid-cols-subgrid" : "min-w-0"}>
                    {card(lesson, academy, layout)}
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
