import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { IconLock, IconLockOpen } from "@/components/shared/icons";

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { WorkspaceMenu } from "@/components/shared/assessment/workspace/view";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useAcademyScope } from "@/modules/auth";
import { changeAssignment } from "../../actions";
import type { AssignmentPermissions } from "../../permissions";
import { assignmentsRootKey } from "../../queries";
import type { Assignment } from "../../types";

type Action = "close" | "reopen";
const COPY: Record<Action, { title: string; body: string; confirm: string; done: string }> = {
  close: {
    title: "Close this assignment?",
    body: "No newly received work can be recorded. Staff can still mark work already received and announce results while the year is open.",
    confirm: "Close", done: "Assignment closed.",
  },
  reopen: {
    title: "Reopen this assignment?",
    body: "It becomes active again and accepts newly received work. Its students don’t change.",
    confirm: "Reopen", done: "Assignment reopened.",
  },
};

/** Owner/Head Admin/Admin lifecycle controls in a menu, each confirmed. */
/** `edit` is the Edit item, first in the menu, once setup is locked. */
export function LifecycleActions({ assignment, permissions, edit, archive }: { assignment: Assignment; permissions: AssignmentPermissions; edit?: ReactNode; archive: ReactNode }) {
  const queryClient = useQueryClient();
  const isCurrentAcademy = useAcademyScope();
  const [pending, setPending] = useState<Action | null>(null);
  const [running, setRunning] = useState(false);
  const menu = (["close", "reopen"] as const).filter((action) => permissions[action]);
  if (menu.length === 0 && !edit && !archive) return null;

  async function run(action: Action) {
    const academyId = assignment.academyId;
    setRunning(true);
    try {
      const result = await changeAssignment({ academyId, assignmentId: assignment.id, expectedVersion: assignment.version, action });
      if (!isCurrentAcademy(academyId)) return;
      if (!result.ok) { toast.error(result.message); return; }
      toast.success(COPY[action].done);
      setPending(null);
    } catch {
      if (isCurrentAcademy(academyId)) toast.error("Could not reach the server. Check your connection and try again.");
    } finally {
      // Refresh either way: a conflict or state error means the screen is out of date.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: assignmentsRootKey(academyId) }),
        queryClient.invalidateQueries({ queryKey: ["assessments", academyId] }),
        queryClient.invalidateQueries({ queryKey: ["assessment-sheet", academyId, "assignment", assignment.id] }),
      ]);
      setRunning(false);
    }
  }

  const icons = { close: IconLock, reopen: IconLockOpen } as const;
  const labels = { close: "Close", reopen: "Reopen" } as const;

  return (
    <>
      <WorkspaceMenu>
        {edit}
        {menu.map(action => {
          const Icon = icons[action];
          return <DropdownMenuItem key={action} onSelect={() => setPending(action)}><Icon />{labels[action]}</DropdownMenuItem>;
        })}
        {archive}
      </WorkspaceMenu>
      <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open && !running) setPending(null); }}>
        <AlertDialogContent>
          {pending && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{COPY[pending].title}</AlertDialogTitle>
                <AlertDialogDescription>{COPY[pending].body}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={running}>Cancel</AlertDialogCancel>
                <AlertDialogAction disabled={running}
                  onClick={(event) => { event.preventDefault(); void run(pending); }}>
                  {running ? "Working…" : COPY[pending].confirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
