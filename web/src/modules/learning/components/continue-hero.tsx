import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, PlayIcon, SparklesIcon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { studentAcademyPath } from "@/lib/routing";
import { ArtworkArt } from "@/components/shared/artwork/art";
import type { LearningHomeData } from "../server";

type Course = LearningHomeData["courses"][number];

/** The student's next lesson, presented as the mobile Home hero. */
export function ContinueHero({ course, artwork, href }: { course?: Course; artwork?: Course["artwork"]; href: string }) {
  const shownArtwork = course?.artwork ?? artwork;
  if (!course) {
    return (
      <section className="relative isolate flex min-h-52 flex-col justify-between overflow-hidden rounded-xl bg-card p-5 text-card-foreground shadow-sm sm:p-6" aria-labelledby="continue-hero-heading">
        <span className="absolute -end-10 -top-14 size-48 rounded-full border border-border/60" aria-hidden="true" />
        <span className="absolute -end-2 -top-6 size-28 rounded-full border border-border/60" aria-hidden="true" />
        {shownArtwork && <ArtworkArt artwork={shownArtwork.artwork} color={shownArtwork.color} variant="banner" className="pointer-events-none absolute inset-y-0 end-0 w-2/5 opacity-90 " aria-hidden="true" />}
        <div className="relative space-y-2">
          <span className="inline-flex size-9 items-center justify-center rounded-lg bg-muted"><HugeiconsIcon icon={SparklesIcon} strokeWidth={1.5} className="size-5" aria-hidden="true" /></span>
          <h2 id="continue-hero-heading" className="font-heading text-2xl font-semibold tracking-tight">Ready when you are</h2>
        </div>
        <Button asChild size="sm" variant="secondary" className="relative mt-6 w-fit"><Link href={href}>Browse lessons <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" /></Link></Button>
      </section>
    );
  }
  const progress = course.total ? Math.round((course.completed / course.total) * 100) : 0;
  return (
    <section className="relative isolate flex min-h-52 flex-col justify-between overflow-hidden rounded-xl bg-card p-5 text-card-foreground shadow-sm sm:p-6" aria-labelledby="continue-hero-heading">
      <span className="absolute -end-12 -top-16 size-64 rounded-full border border-border/60" aria-hidden="true" />
      <span className="absolute end-8 -top-10 size-36 rounded-full border border-border/60" aria-hidden="true" />
      {shownArtwork && <ArtworkArt artwork={shownArtwork.artwork} color={shownArtwork.color} variant="banner" className="pointer-events-none absolute inset-y-0 end-0 w-2/5 opacity-90 " aria-hidden="true" />}
      <div className="relative space-y-3">
        <p className="text-sm font-medium text-muted-foreground">Continue learning</p>
        <div className="max-w-xl space-y-1">
          <h2 id="continue-hero-heading" dir="auto" className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{course.title}</h2>
          <p dir="auto" className="text-sm text-muted-foreground">{course.academy.name} · {course.completed} of {course.total} lessons complete</p>
        </div>
      </div>
      <div className="relative mt-6 flex flex-wrap items-end justify-between gap-4">
        <div className="w-full max-w-xs space-y-2"><p className="text-xs tabular-nums text-muted-foreground">{progress}% complete</p><Progress value={progress} aria-label={`${course.title}: ${course.completed} of ${course.total} completed`} className="h-1.5 bg-muted [&>div]:bg-primary" /></div>
        <Button asChild size="sm" className="mb-0.5 bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-800 dark:hover:bg-emerald-700"><Link href={studentAcademyPath(course.academy.slug, `lessons/${course.id}`)} crumb={course.title}><HugeiconsIcon icon={PlayIcon} strokeWidth={1.5} aria-hidden="true" />Resume lesson</Link></Button>
      </div>
    </section>
  );
}
