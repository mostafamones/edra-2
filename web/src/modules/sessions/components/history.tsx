import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft01Icon, ArrowRight01Icon, UnfoldLessIcon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { IconAlertCircle, IconArchive, IconHistory, IconSearch, IconSearchOff } from "@/components/shared/icons";

import { FilterPopover } from "@/components/shared/filter-popover";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Calendar } from "@/components/ui/calendar";
import { Skeleton } from "@/components/ui/skeleton";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isAcademyManager, type AcademyEntry } from "@/modules/academies";
import { useAuth } from "@/modules/auth";
import { fetchTeamMembers, staffQueryKeys } from "@/modules/staff";
import { fetchSessionHistory, historyQueryKey } from "../queries";
import { HISTORY_ARCHIVE_FILTERS, type HistoryArchiveFilter } from "../types";
import { academyDate, formatDays, shiftDate, weekStart } from "./format";
import { HistoryTable } from "./history-table";

/** The search text, applied after the user pauses typing. */
function useDebounced(value: string, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Re-renders every minute so Today/Yesterday headings follow the clock. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const ARCHIVE_FILTER_LABELS: Record<HistoryArchiveFilter, string> = {
  active: "Not archived",
  archived: "Archived",
  all: "All sessions",
};

/**
 * Finished-session history for one academy week (Sunday to Saturday) or a picked date range; the search
 * applies within it. Until a week is picked, an empty current week falls back to last week.
 */
export function SessionHistory({ academy }: { academy: AcademyEntry }) {
  const now = useMinuteClock();
  const [searchText, setSearchText] = useState("");
  const search = useDebounced(searchText.trim());
  const [range, setRange] = useState<DateRange | undefined>();
  const [archive, setArchive] = useState<HistoryArchiveFilter>("active");
  const [pickedWeek, setPickedWeek] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const thisWeek = weekStart(academyDate(now.toISOString()));
  const weekFilter = (start: string) => ({ search, from: start, to: shiftDate(start, 6), archive });
  // Same key as showing this week, so the probe is the first page when this week has sessions.
  const thisWeekQuery = useInfiniteQuery({
    queryKey: historyQueryKey(academy.id, weekFilter(thisWeek)),
    queryFn: ({ pageParam, signal }) => fetchSessionHistory(academy.id, weekFilter(thisWeek), pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: pickedWeek === null && !range?.from,
  });
  const week = pickedWeek ?? (thisWeekQuery.data?.pages[0]?.sessions.length === 0 ? shiftDate(thisWeek, -7) : thisWeek);
  const ranged = !!range?.from;
  const filtered = search !== "";
  const filter = ranged
    ? { search, from: format(range.from!, "yyyy-MM-dd"), to: format(range.to ?? range.from!, "yyyy-MM-dd"), archive }
    : weekFilter(week);
  const history = useInfiniteQuery({
    queryKey: historyQueryKey(academy.id, filter),
    queryFn: ({ pageParam, signal }) => fetchSessionHistory(academy.id, filter, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const pastSessions = useMemo(() => history.data?.pages.flatMap((page) => page.sessions) ?? [], [history.data]);
  // Avatars and roles for "Started by"; names fall back to the session's snapshot while this loads or fails.
  const { user } = useAuth();
  const members = useQuery({
    queryKey: staffQueryKeys.members(user?.id ?? "", academy.id),
    queryFn: ({ signal }) => fetchTeamMembers(academy.id, signal),
    enabled: !!user,
  });
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const days = new Set(pastSessions.map((session) => academyDate(session.startedAt)));
  const allFolded = days.size > 0 && [...days].every((day) => folded.has(day));
  const foldLabel = allFolded ? "Expand all days" : "Collapse all days";
  const staff = useMemo(() => new Map(members.data?.map((member) => [member.user_id, member])), [members.data]);

  return (
      <section aria-labelledby="history-heading" className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="history-heading" className="text-sm font-semibold">Session History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" size="icon" aria-label={foldLabel} disabled={days.size === 0}
                  onClick={() => setFolded(allFolded ? new Set() : days)}>
                  <HugeiconsIcon icon={allFolded ? UnfoldMoreIcon : UnfoldLessIcon} strokeWidth={1.5} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{foldLabel}</TooltipContent>
            </Tooltip>
            <InputGroup className="sm:w-md">
            <InputGroupInput
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Search by class, group, or teacher"
              aria-label="Search session history"
            />
            <InputGroupAddon><IconSearch /></InputGroupAddon>
            </InputGroup>
            <FilterPopover iconOnly fields={[{
              id: "archive", label: "Sessions", value: archive, defaultValue: "active",
              onChange: (value) => setArchive(value as HistoryArchiveFilter),
              options: HISTORY_ARCHIVE_FILTERS.map((value) => ({ value, label: ARCHIVE_FILTER_LABELS[value] })),
            }]}>
              {/* One segment in the group: a divider only between it and the filter button. */}
              <nav aria-label="History period" data-slot="week-pager" className="flex items-stretch overflow-hidden rounded-md bg-muted/60 *:rounded-none">
                {!ranged && (
                  <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => setPickedWeek(shiftDate(week, -7))}>
                    <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
                  </Button>
                )}
                <Popover open={picking} onOpenChange={setPicking}>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" aria-label={`Showing ${formatDays(filter.from, filter.to)}, pick dates`}>
                      {formatDays(filter.from, filter.to)}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-auto p-0">
                    <Calendar mode="range" selected={range} onSelect={setRange} numberOfMonths={1} defaultMonth={range?.from} />
                    <div className="border-t border-border p-2">
                      <Button variant="ghost" size="sm" className="w-full" onClick={() => { setRange(undefined); setPickedWeek(thisWeek); setPicking(false); }}>
                        This week
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
                {!ranged && (
                  <Button variant="ghost" size="icon" aria-label="Next week" disabled={week >= thisWeek} onClick={() => setPickedWeek(shiftDate(week, 7))}>
                    <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} />
                  </Button>
                )}
              </nav>
            </FilterPopover>
          </div>
        </div>

        {history.isError && (
          <Alert variant="destructive">
            <IconAlertCircle />
            <AlertTitle>Couldn’t load history</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              Check your connection and try again.
              <Button variant="outline" size="sm" onClick={() => void history.refetch()} disabled={history.isFetching}>
                {history.isFetching ? "Retrying…" : "Retry"}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {history.isPending && (
          <div role="status" aria-label="Loading history" className="grid gap-2">
            {[0, 1, 2].map((index) => <Skeleton key={index} className="h-16 rounded-xl" />)}
          </div>
        )}

        {history.data && (pastSessions.length === 0 ? (
          filtered ? (
            <Empty className="min-h-40 rounded-xl border border-dashed border-border py-10">
              <EmptyHeader className="gap-1">
                <EmptyMedia variant="icon"><IconSearchOff aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>No matching sessions</EmptyTitle>
                <EmptyDescription>Try a different search.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button size="sm" variant="outline" onClick={() => setSearchText("")}>Clear search</Button></EmptyContent>
            </Empty>
          ) : archive === "archived" ? (
            <Empty className="min-h-40 rounded-xl border border-dashed border-border bg-card/20 py-10">
              <EmptyHeader className="gap-1">
                <EmptyMedia variant="icon"><IconArchive aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>{!ranged && week === thisWeek ? "No archived sessions this week" : "No archived sessions in these dates"}</EmptyTitle>
                <EmptyDescription>Archived sessions are kept here and don’t count toward attendance.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button size="sm" variant="outline" onClick={() => setArchive("active")}>Show unarchived sessions</Button></EmptyContent>
            </Empty>
          ) : (
            <Empty className="min-h-40 rounded-xl border border-dashed border-border bg-card/20 py-10">
              <EmptyHeader className="gap-1">
                <EmptyMedia variant="icon"><IconHistory aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>{!ranged && week === thisWeek ? "No sessions this week" : "No sessions in these dates"}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )
        ) : (
          <div className="grid gap-2">
            <HistoryTable sessions={pastSessions} canManage={isAcademyManager(academy.role)} now={now} staff={staff} folded={folded} onFoldedChange={setFolded} />
            {history.hasNextPage && (
              <Button variant="ghost" size="sm" className="justify-self-center" onClick={() => void history.fetchNextPage()} disabled={history.isFetchingNextPage}>
                {history.isFetchingNextPage ? "Loading…" : "Show more"}
              </Button>
            )}
          </div>
        ))}
      </section>
  );
}
