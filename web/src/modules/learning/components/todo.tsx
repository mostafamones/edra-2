import Link from "@/components/shared/link";
import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, CheckmarkCircle02Icon, Note01Icon } from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { studentAcademyPath } from "@/lib/routing";
import { StudentExamStatus } from "@/modules/exams/student/components/status";

import type { LearningHomeData } from "../server";

/** Work still to do, in the staff record's Needs attention frame: assignments due first, then open and coming exams. */
export function TodoCard({ due, upcoming, onOpen }: { due: LearningHomeData["due"]; upcoming: LearningHomeData["upcoming"]; onOpen: () => void }) {
  const count = due.length + upcoming.length;
  return (
    <Card aria-labelledby="todo-heading" className="h-full min-w-0 shrink-0 gap-0 rounded-xl py-0 xl:max-h-[22rem]">
      <div className="group relative flex items-center justify-between gap-2 border-b px-5 py-4 transition-colors hover:bg-muted/40">
        <h2 id="todo-heading" className="font-heading text-base font-semibold">
          {/* As in Needs attention: the button's overlay makes the whole header open the sheet while the heading keeps its role. */}
          <button type="button" onClick={onOpen} className="rounded outline-none after:absolute after:inset-0 after:rounded-t-xl focus-visible:after:ring-2 focus-visible:after:ring-ring">To do</button>
        </h2>
        <span className="flex items-center gap-2">
          {count > 0 && <Badge variant="secondary" className="tabular-nums">{count}</Badge>}
          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
        </span>
      </div>
      {count ? (
        // Sized by the left column like Needs attention: about two rows show and the rest scroll.
        <ul className="min-h-0 divide-y overflow-y-auto [@container(max-height:44rem)]:max-h-[8.5rem]">
          {due.map((item) => (
            <Row key={`a:${item.id}`} href={studentAcademyPath(item.academy.slug, `assignments/${item.id}`)} icon={AssignmentsIcon} title={item.title}
              detail={<>{item.academy.name}{item.dueAt && <> · Due <time dateTime={item.dueAt}>{formatAcademyDateTime(item.dueAt)}</time></>}</>}
              badge={<Badge variant={item.status.tone}>{item.status.label}</Badge>} />
          ))}
          {upcoming.map((item) => (
            <Row key={`e:${item.examId}`} href={studentAcademyPath(item.academy.slug, `exams/${item.examId}`)} icon={Note01Icon} title={item.title}
              detail={<>{item.academy.name}{item.opensAt && <> · Opens <time dateTime={item.opensAt}>{formatAcademyDateTime(item.opensAt)}</time></>}</>}
              badge={<StudentExamStatus action={item.action} />} />
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 px-5 py-8 text-center text-sm text-muted-foreground">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.5} className="size-6" aria-hidden="true" />
          <span>Nothing to do right now</span>
        </div>
      )}
    </Card>
  );
}

function Row({ href, icon, title, detail, badge }: { href: string; icon: typeof AssignmentsIcon; title: string; detail: ReactNode; badge: ReactNode }) {
  return (
    <li>
      <Link href={href} crumb={title} className="flex items-center gap-3 px-5 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{detail}</span>
        </span>
        <span className="shrink-0">{badge}</span>
      </Link>
    </li>
  );
}
