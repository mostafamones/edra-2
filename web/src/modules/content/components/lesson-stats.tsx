import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { cardVariant, type CardVariant } from "@/components/shared/card-variant";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { rise } from "@/lib/rise";
import { loadStaffLessonLearning } from "../progress/staff";

/** How students unlocked for a published lesson are progressing, as headline cards like the student sheet's. */
export function LessonStats({ academyId, lessonId, variant }: { academyId: string; lessonId: string; variant?: CardVariant }) {
  const learning = useQuery({ queryKey: ["content", academyId, "lesson", lessonId, "learning"], queryFn: ({ signal }) => loadStaffLessonLearning(academyId, lessonId, signal) });
  const data = learning.data;
  const percent = data?.averageCompleted != null && data.total ? Math.round(data.averageCompleted / data.total * 100) : null;
  const stats = [
    { label: "Unlocked students", value: data ? `${data.unlocked}` : "—", sub: null },
    { label: "Average progress", value: percent !== null ? `${percent}%` : "—", sub: data?.averageCompleted != null ? `${data.averageCompleted} of ${data.total} items` : null },
    { label: "Completed", value: data ? `${data.completed}` : "—", sub: data?.unlocked ? `of ${data.unlocked} students` : null },
  ];
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
    {stats.map((stat, index) => <Card key={stat.label} className={`rise-in gap-1.5 rounded-xl px-5 pt-4 pb-5 dark:shadow-none ${cardVariant(variant)}`} style={rise(index + 2)}>
      <span className="text-sm text-muted-foreground">{stat.label}</span>
      {learning.isPending ? <Skeleton className="h-9 w-16" aria-hidden="true" />
        : <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">{stat.value}</span>}
      <span className="h-4 text-xs tabular-nums text-muted-foreground">{learning.isError ? "Couldn’t load" : stat.sub}</span>
      {index === 1 && percent !== null && <Progress aria-label="Average progress" value={percent} className="h-1.5" />}
    </Card>)}
  </div>;
}
