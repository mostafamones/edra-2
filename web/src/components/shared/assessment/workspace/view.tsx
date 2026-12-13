
import type { ReactNode } from "react";
import Link from "@/components/shared/link";
import { IconAlertCircle, IconCalendar, IconChecklist, IconDots, IconPencil } from "@/components/shared/icons";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { HeaderActions } from "@/components/shared/header-actions";
import { AssessmentSheetButton } from "../sheet-button";
import { useOpenSheet } from "@/components/shared/sheet-stack";
import { Separator } from "@/components/ui/separator";
import { formatAcademyDateTime } from "@/lib/academy-time";
import type { MarkFocus } from "@/modules/assignments";
import { useCanonicalHref } from "@/modules/navigation";

export type RecordLayout = {
  identity: ReactNode;
  notices: ReactNode;
  showStudents: (focus?: MarkFocus) => void;
  showQuestions: (partId?: string) => void;
  showOverview: () => void;
};

type Props = {
  noun: "assignment" | "exam";
  labels: ReactNode;
  createdAt: string;
  route: string;
  id: string;
  title: string;
  description: string;
  /** Next to the title: the state or phase badge. */
  badge: ReactNode;
  /** The row of facts under the title: audience, due date, timer. */
  meta: ReactNode;
  /** The marking sheet trigger. */
  mark: boolean;
  canEdit: boolean;
  /** Once setup is locked, Edit moves into the actions menu and Mark takes its place. */
  editInMenu?: boolean;
  /** The lifecycle menu or dialogs of the type; `edit` is the Edit menu item while `editInMenu`. */
  more?: (edit: ReactNode) => ReactNode;
  /** Icon-only archive control, leftmost of the actions. */
  archive?: ReactNode;
  yearOpen: boolean;
  archived: boolean;
  ready: boolean;
  /** What still blocks setup, shown while the assessment is not ready. */
  setup: ReactNode;
  /** Further notices of the type, below the record. */
  notices?: ReactNode;
  overview: (api: RecordLayout) => ReactNode;
};

export function WorkspaceView(props: Props) {
  const { noun, route, id, title, badge, meta, mark, canEdit, editInMenu, more, archive, yearOpen, archived, ready, setup, notices, description, overview, labels, createdAt } = props;
  const href = useCanonicalHref();
  const open = useOpenSheet();
  const request = { kind: "assessment", type: noun, id } as const;
  const showStudents = (focus?: MarkFocus) => open?.({ ...request, tab: "students", focus });
  const showQuestions = (partId?: string) => open?.({ ...request, tab: "questions", partId });
  const showOverview = () => open?.({ ...request, tab: "summary" });
  const editHref = href(`/app/${route}/${id}/edit`);
  const menuEdit = canEdit && editInMenu ? <DropdownMenuItem asChild><Link href={editHref}><IconPencil />Edit</Link></DropdownMenuItem> : null;
  const identity = (
    <Card className="rise-in min-w-0 gap-5 p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-44">
          <h1 dir="auto" className="font-heading text-2xl leading-tight font-semibold tracking-tight wrap-anywhere">{title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 *:data-[slot=button]:h-8">
          {archive}
          {more?.(menuEdit)}
          {mark && <Button variant="outline" size="sm" onClick={() => open?.({ ...request, tab: "mark" })}><IconChecklist />Mark</Button>}
          {canEdit && !editInMenu && (
            <Button asChild size="sm" variant={ready ? "outline" : "default"}>
              <Link href={editHref}><IconPencil />{ready ? "Edit" : "Continue editing"}</Link>
            </Button>
          )}
        </div>
        <div className="flex w-full min-w-0 items-center gap-1.5">
          <Badge variant="secondary" className="capitalize">{noun}</Badge>
          {badge}
          <Separator orientation="vertical" className="mx-0.5 h-3.5! self-center!" />
          {labels}
        </div>
      </header>
      {description && <p dir="auto" className="text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">{description}</p>}
      <div className="mt-auto grid gap-x-5 gap-y-4 sm:grid-cols-2">{meta}</div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <IconCalendar className="size-4" aria-hidden="true" />
          <time dateTime={createdAt}>Created {formatAcademyDateTime(createdAt)}</time>
        </p>
        <div className="flex items-center gap-1">
          <Button size="xs" variant="ghost" onClick={() => showStudents()}>Students</Button>
        </div>
      </div>
    </Card>
  );
  const feedback = (
    <>
      {!yearOpen && (
        <Alert>
          <IconAlertCircle />
          <AlertTitle>Read-only</AlertTitle>
          <AlertDescription>This {noun} belongs to a closed academic year.</AlertDescription>
        </Alert>
      )}
      {yearOpen && !archived && !ready && (
        <Alert>
          <IconAlertCircle />
          <AlertTitle>Setup isn’t finished</AlertTitle>
          <AlertDescription>{setup}</AlertDescription>
        </Alert>
      )}
      {notices}
    </>
  );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <HeaderActions><AssessmentSheetButton type={noun} id={id} /></HeaderActions>
      {overview({ identity, notices: feedback, showStudents, showQuestions, showOverview })}
    </div>
  );
}

/** The actions menu for types without one of their own. */
export function WorkspaceMenu({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="icon-sm" aria-label="More actions"><IconDots /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
