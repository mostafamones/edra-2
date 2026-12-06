import type { UseQueryResult } from "@tanstack/react-query";
import { QueryContent } from "@/components/shared/query-content";
import { AttendanceCard } from "@/components/shared/student-overview/attendance-card";
import type { loadStudentAttendance } from "@/modules/attendance";

type AttendanceData = Awaited<ReturnType<typeof loadStudentAttendance>>;

/** The staff record's attendance card; each session block opens the session. */
export function StudentAttendance({ query, base }: { query: UseQueryResult<AttendanceData, Error>; base: string }) {
  return (
    <AttendanceCard
      rows={query.data}
      sessionHref={id => `${base}/attendance/${id}`}
      fallback={<QueryContent query={query} label="attendance" isEmpty={() => false} emptyTitle="No finalized attendance">{() => null}</QueryContent>}
    />
  );
}
