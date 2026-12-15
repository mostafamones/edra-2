import type { MouseEvent, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { loadLesson } from "../actions";
import { LessonDetailsCard } from "./lesson-card";

/**
 * A referenced lesson as a bordered `LessonDetailsCard`, sharing the lesson sheet's cached read. `fallback` shows while
 * it cannot be read, so a reference never claims more than the reader sees.
 */
export function LessonReferenceCard({ academyId, lessonId, href, onOpen, fallback, className }: {
  academyId: string; lessonId: string; href?: string; onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void; fallback: ReactNode; className?: string;
}) {
  const query = useQuery({ queryKey: ["content", academyId, "lesson", lessonId], queryFn: () => loadLesson(academyId, lessonId), refetchOnWindowFocus: false, retry: false });
  if (query.isPending) return <Skeleton className="h-28 w-full rounded-xl" />;
  if (!query.data) return fallback;
  const { lesson, programLabel, labelIds } = query.data;
  return <LessonDetailsCard academyId={academyId} lesson={lesson} programLabel={programLabel} labelIds={labelIds} variant="border" href={href} onOpen={onOpen} className={className} />;
}
