import { useRef, useState } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Book02Icon, CheckmarkCircle02Icon, SparklesIcon } from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { studentAcademyPath } from "@/lib/routing";
import { cn } from "@/lib/utils";

import { ClassBadges, CourseFacts, NEW_FOR, ORDER, type Lesson } from "./card";

// Static classes so Tailwind keeps them; a lesson's field (else type, else the lesson) picks one, so a field's lessons match.
const COVERS = ["bg-chart-1/25", "bg-chart-2/20", "bg-chart-3/20", "bg-chart-4/20", "bg-chart-5/20"];
function cover(key: string) {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return COVERS[Math.abs(hash) % COVERS.length];
}

/**
 * A published lesson as a Discover listing: a cover, what it contains, and whether the student bought it.
 * Progress and time left stay on My courses.
 */
export function StoreCard({ lesson, slug, academyId, academyName, now }: { lesson: Lesson; slug: string; academyId: string; academyName: string; now: number }) {
  const href = studentAcademyPath(slug, `lessons/${lesson.id}`);
  // Bought: a coupon redeemed or access granted, even if it has since expired.
  const owned = lesson.access.status === "active" || lesson.access.status === "expired";
  const fresh = now - new Date(lesson.publishedAt).getTime() < NEW_FOR;
  const contents = ORDER.flatMap((kind) => lesson.contents.filter((entry) => entry.kind === kind && entry.total > 0));
  const titleRef = useRef<HTMLHeadingElement>(null);
  // The full name shows only when the one-line title is cut off.
  const [fullTitle, setFullTitle] = useState(false);
  const action = owned ? "Open" : lesson.access.status === "revoked" ? "View" : "Redeem coupon";

  return (
    <Card size="sm" className="relative h-full gap-0 overflow-hidden rounded-xl bg-muted/50 py-0 shadow-none transition-colors hover:bg-muted/70 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50">
      <div className={cn("relative flex h-24 shrink-0 items-center justify-center", cover(lesson.field?.id ?? lesson.type?.id ?? lesson.id))}>
        <HugeiconsIcon icon={Book02Icon} strokeWidth={1.5} className="size-8 text-foreground/50" aria-hidden="true" />
        <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
          {fresh ? <Badge variant="secondary" className="bg-background/85"><HugeiconsIcon icon={SparklesIcon} strokeWidth={1.5} aria-hidden="true" />New</Badge> : <span />}
          {owned && <Badge variant="secondary" className="bg-background/85 text-primary"><HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.5} aria-hidden="true" />Purchased</Badge>}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2.5 p-4 pb-3">
        <h3 dir="auto" ref={titleRef} className="truncate font-heading text-sm font-semibold leading-snug text-foreground">
          <Link href={href} crumb={lesson.title} className="outline-none after:absolute after:inset-0 after:rounded-xl">
            {/* Raised above the card-wide link overlay so only the title opens the full-name tooltip; clicks still reach the link. */}
            <Tooltip delayDuration={400} open={fullTitle} onOpenChange={(open) => setFullTitle(open && !!titleRef.current && titleRef.current.scrollWidth > titleRef.current.clientWidth)}>
              <TooltipTrigger asChild><span className="relative z-10">{lesson.title}</span></TooltipTrigger>
              <TooltipContent dir="auto">{lesson.title}</TooltipContent>
            </Tooltip>
          </Link>
        </h3>
        <div className="mt-auto flex min-w-0 flex-wrap gap-1">
          <Badge variant="outline" dir="auto" className="max-w-full truncate text-muted-foreground">{academyName}</Badge>
          <ClassBadges lesson={lesson} />
        </div>
      </div>
      <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-t border-border py-2 pr-2.5 pl-4 text-xs text-muted-foreground">
        {/* pr-2.5 matches the cover badges' inset, so the action button lines up under the Purchased badge. */}
        {/* The same material popovers as My courses cards: counts by kind, titles on open. */}
        {contents.length ? <CourseFacts shown={{ contents }} lessonId={lesson.id} academyId={academyId} /> : <span>No materials</span>}
        <Button size="xs" variant={owned ? "outline" : "default"} className="relative z-10 shrink-0" asChild>
          <Link href={href} crumb={lesson.title}>{action}</Link>
        </Button>
      </div>
    </Card>
  );
}
