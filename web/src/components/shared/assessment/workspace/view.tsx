
import { useState, type ReactNode } from "react";
import Link from "@/components/shared/link";
import { IconAlertCircle, IconDots, IconPencil } from "@/components/shared/icons";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCanonicalHref } from "@/modules/navigation";

export type WorkspaceTab = "overview" | "students";

type Props = {
  noun: string;
  route: string;
  id: string;
  title: string;
  /** Next to the title: the state or phase badge. */
  badge: ReactNode;
  /** The row of facts under the title: audience, due date, timer. */
  meta: ReactNode;
  /** The marking sheet trigger. */
  mark?: ReactNode;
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
  /** Further notices of the type, above the tabs. */
  notices?: ReactNode;
  /** The count beside the Students tab. */
  studentCount: ReactNode;
  overview: (api: { showStudents: () => void }) => ReactNode;
  students: ReactNode;
};

/**
 * The workspace every assessment shares: a header (title, state, facts, actions), the read-only and
 * setup notices, then an Overview tab and a Students tab. Types fill the slots.
 */
export function WorkspaceView(props: Props) {
  const { noun, route, id, title, badge, meta, mark, canEdit, editInMenu, more, archive, yearOpen, archived, ready, setup, notices, studentCount, overview, students } = props;
  const href = useCanonicalHref();
  const [view, setView] = useState<WorkspaceTab>("overview");
  const editHref = href(`/app/${route}/${id}/edit`);
  const menuEdit = canEdit && editInMenu ? <DropdownMenuItem asChild><Link href={editHref}><IconPencil />Edit</Link></DropdownMenuItem> : null;
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="min-w-0 text-xl font-semibold tracking-tight wrap-anywhere">{title}</h1>
            {badge}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">{meta}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {archive}
          {editInMenu ? <>{more?.(menuEdit)}{mark}</> : <>
            {mark}
            {more?.(null)}
            {canEdit && <Button asChild><Link href={editHref}><IconPencil />{ready ? "Edit" : "Continue editing"}</Link></Button>}
          </>}
        </div>
      </header>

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

      <Tabs value={view} onValueChange={(value) => setView(value as WorkspaceTab)} className="min-w-0 gap-4">
        <TabsList className="self-start">
          <TabsTrigger value="overview" className="flex-none px-3">Overview</TabsTrigger>
          <TabsTrigger value="students" className="flex-none px-3">
            Students
            <span className="rounded-md bg-foreground/5 px-1.5 text-xs text-muted-foreground tabular-nums">{studentCount}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview">{overview({ showStudents: () => setView("students") })}</TabsContent>
        <TabsContent value="students">{students}</TabsContent>
      </Tabs>
    </>
  );
}

/** The actions menu for types without one of their own. */
export function WorkspaceMenu({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><IconDots /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}
