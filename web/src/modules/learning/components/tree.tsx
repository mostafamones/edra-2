import { useEffect, useRef, useState } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArrowRight01Icon, BookOpen01Icon, Calendar03Icon, Cancel01Icon, Folder01Icon, Search01Icon, SearchRemoveIcon, SquareLock01Icon } from "@hugeicons/core-free-icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useRememberStudentList } from "@/components/shared/student-list-return";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { usePathname, useRouter } from "@/lib/navigation";
import { studentAcademyPath } from "@/lib/routing";
import { cn } from "@/lib/utils";
import type { CurriculumLesson } from "@/modules/content/server";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { findArtwork } from "@/lib/artwork";

import type { LearningLessonsData } from "../server";
import { buildTree, readTreeMemory, treeKey, writeTreeMemory, type TreeNode } from "../tree";
import { AcademyFilter } from "./academy-filter";
import { lessonStarted } from "../started";
import { Pager } from "./pager";

type Group = LearningLessonsData["groups"][number];

/** My lessons and Show all as one collapsible curriculum tree per academy. */
export function LessonTree({ data: { userId, all, search, scope, groups, academies } }: { data: LearningLessonsData }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(search);
  const picked = scope?.slug;
  const query = { ...(search && { q: search }), ...(all && { show: "all" }), ...(picked && { academy: picked }) };
  const queryString = new URLSearchParams({ ...query, ...(scope && scope.page > 1 && { page: String(scope.page) }) }).toString();
  useRememberStudentList("lessons", queryString, userId);
  // Back and Forward change the search without remounting; follow it.
  const [urlSearch, setUrlSearch] = useState(search);
  if (urlSearch !== search) { setUrlSearch(search); setText(search); }

  const key = treeKey({ userId, all, slug: picked, search, page: scope?.page });
  const searching = search !== "";
  const defaults = groups.flatMap(({ curriculum }) => searching
    ? curriculum?.lessons.flatMap(lesson => lesson.path.map(section => section.id)) ?? []
    : curriculum?.expand ?? []);
  const [open, setOpen] = useState<Set<string> | null>(null);
  // Restore remembered expansion and position after hydration, once per view.
  const restored = useRef<string | null>(null);
  useEffect(() => {
    if (restored.current === key) return;
    restored.current = key;
    const memory = readTreeMemory(key);
    setOpen(memory ? new Set(memory.open) : null);
    if (memory) requestAnimationFrame(() => window.scrollTo({ top: memory.scrollY }));
  }, [key]);
  const isOpen = (id: string) => open ? open.has(id) : defaults.includes(id);
  function toggle(id: string, next: boolean) {
    const current = new Set(open ?? defaults);
    if (next) current.add(id); else current.delete(id);
    setOpen(current);
    writeTreeMemory(key, { open: [...current], scrollY: window.scrollY });
  }
  // Leaving for a lesson records where the list was.
  useEffect(() => {
    const save = () => writeTreeMemory(key, { open: [...(open ?? defaults)], scrollY: window.scrollY });
    window.addEventListener("pagehide", save);
    return () => { save(); window.removeEventListener("pagehide", save); };
  });

  function go(params: Record<string, string>) {
    const next = new URLSearchParams(params);
    router.push(next.size ? `${pathname}?${next}` : pathname);
  }
  const failed = groups.filter((group) => group.failed);
  const shown = groups.filter((group) => group.curriculum && group.curriculum.lessons.length > 0);
  const many = groups.length > 1;
  const more = groups.filter((group) => group.curriculum?.hasMore);

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <AcademyFilter academies={academies} value={picked} query={query} />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <form role="search" className="sm:max-w-xs sm:flex-1" onSubmit={(event) => { event.preventDefault(); go({ ...query, q: text.trim() }); }}>
          <InputGroup>
            <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput name="q" type="search" className="[&::-webkit-search-cancel-button]:appearance-none" value={text} onChange={(event) => setText(event.target.value)} maxLength={100} aria-label="Search lessons" placeholder="Search lessons" />
            {text && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" className="text-muted-foreground hover:text-foreground" aria-label="Clear search" onClick={() => { setText(""); if (search) go({ ...query, q: "" }); }}>
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
        </form>
        <Label className="gap-2 self-end text-sm font-normal sm:self-auto">
          <Switch checked={all} onCheckedChange={(next) => go({ ...(search && { q: search }), ...(picked && { academy: picked }), ...(next && { show: "all" }) })} />Show all
        </Label>
      </div>
      {failed.length > 0 && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
          <AlertTitle>Could not load {failed.map((group) => group.academy.name).join(", ")}.</AlertTitle>
        </Alert>
      )}
      {shown.length === 0 ? (
        failed.length < groups.length || groups.length === 0 ? (
          <Empty className="min-h-56 rounded-xl border border-dashed bg-card/20 py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon"><HugeiconsIcon icon={searching ? SearchRemoveIcon : BookOpen01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>{searching ? "No matching lessons" : "No lessons to show"}</EmptyTitle>
            </EmptyHeader>
            {searching && <EmptyContent><Button variant="outline" size="sm" onClick={() => go({ ...query, q: "" })}>Clear search</Button></EmptyContent>}
            {!searching && !all && <EmptyContent><Button variant="outline" size="sm" onClick={() => go({ ...query, show: "all" })}>Show all</Button></EmptyContent>}
          </Empty>
        ) : null
      ) : (
        <div className="space-y-6">
          {shown.map((group) => (
            <section key={group.academy.id} aria-label={many ? group.academy.name : "Lessons"} className="space-y-2">
              {many && <h2 dir="auto" className="font-heading text-base font-semibold tracking-tight">{group.academy.name}</h2>}
              <Nodes nodes={buildTree(group.curriculum!.lessons)} group={group} depth={0} isOpen={isOpen} toggle={toggle} />
            </section>
          ))}
        </div>
      )}
      {scope && <Pager page={scope.page} hasMore={more.length > 0} query={query} />}
      {!scope && more.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {more.map(({ academy }) => <Button key={academy.id} variant="outline" size="sm" asChild><Link href={`?${new URLSearchParams({ ...query, academy: academy.slug })}`}>More in {academy.name}</Link></Button>)}
        </div>
      )}
    </main>
  );
}

type NodesProps = { nodes: TreeNode[]; group: Group; depth: number; isOpen: (id: string) => boolean; toggle: (id: string, open: boolean) => void };

function Nodes({ nodes, group, depth, isOpen, toggle }: NodesProps) {
  return (
    <ul className={cn("space-y-0.5", depth > 0 && "ms-4 border-s ps-2 sm:ms-5")}>
      {nodes.map((node) => node.kind === "section" ? (
        <li key={node.id}>
          <Collapsible open={isOpen(node.id)} onOpenChange={(next) => toggle(node.id, next)}>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="group h-auto min-h-11 w-full justify-start gap-2 px-2 py-2 text-start font-semibold whitespace-normal">
                <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 rtl:-scale-x-100 motion-reduce:transition-none" aria-hidden="true" />
                <HugeiconsIcon icon={Folder01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span dir="auto" className="min-w-0 flex-1 break-words">{node.name}</span>
                <Badge variant="secondary" className="tabular-nums">{node.lessons}</Badge>
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <Nodes nodes={node.children} group={group} depth={depth + 1} isOpen={isOpen} toggle={toggle} />
            </CollapsibleContent>
          </Collapsible>
        </li>
      ) : (
        <li key={node.lesson.id}><LessonRow lesson={node.lesson} slug={group.academy.slug} resume={group.curriculum?.resumeId === node.lesson.id} /></li>
      ))}
    </ul>
  );
}

const ACCESS_LABELS = { locked: "Locked", active: "Available", expired: "Access expired", revoked: "Revoked" } as const;

function LessonRow({ lesson, slug, resume }: { lesson: CurriculumLesson; slug: string; resume: boolean }) {
  const row = "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2";
  if (lesson.upcoming) {
    // Upcoming: title and Cairo publication time only; nothing to open, redeem or track yet.
    return (
      <div className={cn(row, "text-muted-foreground")}>
        <LessonMark lesson={lesson} icon={Calendar03Icon} />
        <span dir="auto" className="min-w-0 flex-1 break-words text-sm">{lesson.title}</span>
        <Badge variant="outline">Upcoming · {formatAcademyDateTime(lesson.upcoming.scheduledFor)}</Badge>
      </div>
    );
  }
  const { completed = 0, total = 0 } = lesson.progress ?? {};
  const held = lesson.access.status === "active" || lesson.access.status === "expired";
  const href = studentAcademyPath(slug, `lessons/${lesson.id}`);
  return (
    <div className={cn(row, "hover:bg-muted/60", resume && "bg-muted")}>
      <Link href={href} crumb={lesson.title} className="flex min-h-6 min-w-0 flex-1 items-center gap-3 text-sm font-medium outline-none focus-visible:underline">
        <LessonMark lesson={lesson} icon={held ? BookOpen01Icon : SquareLock01Icon} locked={!held} />
        <span dir="auto" className="min-w-0 break-words">{lesson.title}</span>
      </Link>
      <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
        {resume && <Badge>Continue</Badge>}
        {held && total > 0 && <span className="tabular-nums">{completed}/{total}</span>}
        <span>{lesson.access.status === "active" && !lesson.blocker
          ? total > 0 && completed === total ? "Watched" : lessonStarted(lesson) ? "Resume" : "Start"
          : lesson.blocker ? "Locked" : ACCESS_LABELS[lesson.access.status]}</span>
      </span>
      {lesson.blocker && (
        <p className="basis-full ps-11 text-xs text-muted-foreground">
          {"lessonId" in lesson.blocker
            ? <>Finish <Link className="inline-flex min-h-6 items-center underline underline-offset-4" href={studentAcademyPath(slug, `lessons/${lesson.blocker.lessonId}`)}>{lesson.blocker.title}</Link> first</>
            : "Finish the earlier lessons first"}
        </p>
      )}
    </div>
  );
}
/** The lesson's artwork as a small tile (its own, else its nearest section's), or its state icon on a muted tile; locked lessons keep the lock visible. */
function LessonMark({ lesson, icon, locked = false }: { lesson: CurriculumLesson; icon: typeof BookOpen01Icon; locked?: boolean }) {
  const shown = lesson.artworks?.find((entry) => findArtwork(entry.artwork));
  if (!shown) {
    return (
      <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-md bg-muted", locked || lesson.upcoming ? "text-muted-foreground" : "text-primary")}>
        <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-4" />
      </span>
    );
  }
  return (
    <ArtworkArt artwork={shown.artwork} color={shown.color} variant="tile" aria-hidden="true" className={cn("size-8 shrink-0 rounded-md", (locked || lesson.upcoming) && "opacity-60 grayscale")}>
      {locked && <span className="absolute inset-0 grid place-items-center bg-background/40"><HugeiconsIcon icon={SquareLock01Icon} strokeWidth={1.5} className="size-4" /></span>}
    </ArtworkArt>
  );
}
