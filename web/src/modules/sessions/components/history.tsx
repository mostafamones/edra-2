import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { IconAlertCircle, IconArchive, IconHistory, IconSearch, IconSearchOff } from "@/components/shared/icons";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { isAcademyManager, type AcademyEntry } from "@/modules/academies";
import { useAuth } from "@/modules/auth";
import { fetchTeamMembers, staffQueryKeys } from "@/modules/staff";
import { fetchSessionHistory, historyQueryKey } from "../queries";
import type { HistoryArchiveFilter } from "../types";
import { HistoryRange } from "./history-range";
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

/** Searchable finished-session history; its unfiltered query shares the cache with the Sessions page. */
export function SessionHistory({ academy }: { academy: AcademyEntry }) {
  const now = useMinuteClock();
  const [searchText, setSearchText] = useState("");
  const search = useDebounced(searchText.trim());
  const [range, setRange] = useState<DateRange | undefined>();
  const [archive, setArchive] = useState<HistoryArchiveFilter>("active");
  const filter = useMemo(() => ({
    search,
    from: range?.from ? format(range.from, "yyyy-MM-dd") : null,
    to: range?.from ? format(range.to ?? range.from, "yyyy-MM-dd") : null,
    archive,
  }), [search, range, archive]);
  const filtered = search !== "" || filter.from !== null;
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
  const staff = useMemo(() => new Map(members.data?.map((member) => [member.user_id, member])), [members.data]);

  return (
      <section aria-labelledby="history-heading" className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="history-heading" className="text-sm font-semibold">History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={archive} onValueChange={(value) => setArchive(value as HistoryArchiveFilter)}>
              <SelectTrigger aria-label="Archived sessions" className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(ARCHIVE_FILTER_LABELS) as HistoryArchiveFilter[]).map((value) => (
                  <SelectItem key={value} value={value}>{ARCHIVE_FILTER_LABELS[value]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <HistoryRange value={range} onChange={setRange} />
            <InputGroup className="sm:w-72">
            <InputGroupInput
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Search by class, group, or teacher"
              aria-label="Search session history"
            />
            <InputGroupAddon><IconSearch /></InputGroupAddon>
            </InputGroup>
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
                <EmptyDescription>Try a different search or dates.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button size="sm" variant="outline" onClick={() => { setSearchText(""); setRange(undefined); }}>Clear filters</Button></EmptyContent>
            </Empty>
          ) : archive === "archived" ? (
            <Empty className="min-h-40 rounded-xl border border-dashed border-border bg-card/20 py-10">
              <EmptyHeader className="gap-1">
                <EmptyMedia variant="icon"><IconArchive aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>No archived sessions</EmptyTitle>
                <EmptyDescription>Archived sessions are kept here and don’t count toward attendance.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent><Button size="sm" variant="outline" onClick={() => setArchive("active")}>Show unarchived sessions</Button></EmptyContent>
            </Empty>
          ) : (
            <Empty className="min-h-40 rounded-xl border border-dashed border-border bg-card/20 py-10">
              <EmptyHeader className="gap-1">
                <EmptyMedia variant="icon"><IconHistory aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>No past sessions</EmptyTitle>
                <EmptyDescription>Finished sessions appear here.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        ) : (
          <div className="grid gap-2">
            <HistoryTable sessions={pastSessions} canManage={isAcademyManager(academy.role)} now={now} staff={staff} />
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
