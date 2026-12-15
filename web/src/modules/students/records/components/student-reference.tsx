import type { MouseEvent, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { fetchStudentRecord, studentRecordQueryKey } from "../queries";
import { StudentCard } from "./student-card";

/**
 * A referenced student as a bordered `StudentCard`, read fresh through the authenticated student endpoint. `fallback`
 * shows while it cannot be read (a refusal or missing record), so a reference never claims more than the reader sees.
 */
export function StudentReferenceCard({ academy, recordId, level, href, onOpen, fallback, className }: {
  academy: AcademyEntry; recordId: string; level: string; href?: string; onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void; fallback: ReactNode; className?: string;
}) {
  const query = useQuery({ queryKey: studentRecordQueryKey(academy.id, recordId), queryFn: ({ signal }) => fetchStudentRecord(academy.id, recordId, signal), retry: false });
  if (query.isPending) return <Skeleton className="h-28 w-full rounded-xl" />;
  if (!query.data) return fallback;
  return <StudentCard academy={academy} student={query.data} level={level} variant="border" recordHref={href} onRecordOpen={onOpen} className={className} />;
}
