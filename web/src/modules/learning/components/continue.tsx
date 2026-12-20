import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Books01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { studentAcademyPath } from "@/lib/routing";

import type { LearningHomeData } from "../server";

/** Started, unfinished courses with their progress, in the staff record's learning snapshot frame. */
export function ContinueCard({ courses, href }: { courses: LearningHomeData["courses"]; href: string }) {
  return (
    <Card aria-labelledby="continue-heading" className="h-full min-h-0 min-w-0 flex-1 gap-0 rounded-xl py-0">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-4">
        <h2 id="continue-heading" className="font-heading text-base font-semibold">Your courses</h2>
        <Button variant="outline" size="sm" asChild>
          <Link href={href}>
            View all
            <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </Button>
      </div>
      {courses.length ? (
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
          {courses.map((course) => (
            <li key={course.id}>
              <Link href={studentAcademyPath(course.academy.slug, `lessons/${course.id}`)} crumb={course.title} className="flex flex-col gap-2 px-5 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    <span dir="auto" className="block truncate text-sm font-medium">{course.title}</span>
                    <span dir="auto" className="block truncate text-xs text-muted-foreground">{course.academy.name}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{course.completed} / {course.total}</span>
                </span>
                <Progress value={(course.completed / course.total) * 100} aria-label={`${course.title}: ${course.completed} of ${course.total} completed`} className="h-1.5" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-8 text-center text-sm text-muted-foreground">
          <HugeiconsIcon icon={Books01Icon} strokeWidth={1.5} className="size-6" aria-hidden="true" />
          <span>No courses in progress</span>
        </div>
      )}
    </Card>
  );
}
