import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AttendanceRequestError, attendanceQueryKey, fetchAttendance } from "../queries";
import { AttendanceOverview } from "./overview";

/** The session's recorded and attended counts, sharing the attendance page's cache. Read-only; recording stays on the session page. */
export function AttendanceSummary({ academyId, sessionId }: { academyId: string; sessionId: string }) {
  const query = useQuery({
    queryKey: attendanceQueryKey(academyId, sessionId),
    queryFn: ({ signal }) => fetchAttendance(academyId, sessionId, signal),
    retry: (count, error) => !(error instanceof AttendanceRequestError && [400, 403, 404].includes(error.status)) && count < 2,
  });
  if (query.data) return <AttendanceOverview counts={query.data.counts} />;
  if (query.isError) return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
      Couldn’t load attendance.
      <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
    </div>
  );
  return <Skeleton role="status" aria-label="Loading attendance" className="h-16 rounded-lg" />;
}
