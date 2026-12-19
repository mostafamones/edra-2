import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Delete02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { deleteNote } from "./actions";

export function DeleteNote({ academyId, id, shared }: { academyId: string; id: string; shared: boolean }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: async () => {
      if (!await deleteNote({ data: { academyId, id } })) throw new Error("Couldn’t delete note.");
    },
    onSuccess: () => {
      setOpen(false);
      void client.invalidateQueries({ queryKey: ["academic-notes"] });
    },
  });
  return <AlertDialog open={open} onOpenChange={next => {
    if (remove.isPending) return;
    remove.reset();
    setOpen(next);
  }}>
    <Tooltip delayDuration={350}><TooltipTrigger asChild><AlertDialogTrigger asChild>
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Delete note"
        className="ms-auto -my-0.5 self-center text-muted-foreground opacity-0 transition-opacity group-hover/note:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 hover:text-destructive">
        <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} aria-hidden="true" />
      </Button>
    </AlertDialogTrigger></TooltipTrigger><TooltipContent>Delete note</TooltipContent></Tooltip>
    <AlertDialogContent size="sm">
      <AlertDialogHeader>
        <AlertDialogTitle>Delete this note?</AlertDialogTitle>
        <AlertDialogDescription>{shared ? "This note will disappear from all records and everyone you shared it with will lose access." : "This note will disappear from all linked records."}</AlertDialogDescription>
      </AlertDialogHeader>
      {remove.isError && <p role="alert" className="text-sm text-destructive">Couldn’t delete note. Try again.</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
        <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>{remove.isPending ? "Deleting…" : "Delete"}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
