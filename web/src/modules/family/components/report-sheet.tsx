import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, LinkSquare02Icon, ViewIcon } from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { isAcademyManager } from "@/modules/academies/roles";
import type { AcademyEntry } from "@/modules/academies";

import { fetchParentConsent, fetchReportLink, updateParentConsent, updateReportLink } from "../actions";
import { parentReportKeys } from "../queries";
import type { FamilyResult } from "../types";

const unwrap = <T,>(result: FamilyResult<T>) => { if (!result.ok) throw new Error(result.message); return result.data; };

/** Staff student details: report preview, link management (managers) and the parent's WhatsApp opt-in. */
export function ParentReportSheet({ academy, recordId, previewHref, open, onOpenChange }: {
  academy: AcademyEntry; recordId: string; previewHref: string; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const manager = isAcademyManager(academy.role);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        <SheetHeader><SheetTitle>Parent report</SheetTitle></SheetHeader>
        {open && (
          <div className="flex flex-col gap-5 overflow-y-auto px-4 pb-6">
            <Button variant="outline" asChild className="self-start">
              <Link href={previewHref}><HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Preview</Link>
            </Button>
            {manager && <><Separator /><LinkSection academyId={academy.id} recordId={recordId} /></>}
            <Separator />
            <ConsentSection academyId={academy.id} recordId={recordId} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function LinkSection({ academyId, recordId }: { academyId: string; recordId: string }) {
  const client = useQueryClient();
  const key = parentReportKeys.link(academyId, recordId);
  // The secret stays in memory only while the sheet shows it.
  const link = useQuery({ queryKey: key, queryFn: async () => unwrap(await fetchReportLink(academyId, recordId)), staleTime: 0, gcTime: 0 });
  const [confirm, setConfirm] = useState<"replace" | "revoke" | null>(null);
  const change = useMutation({
    mutationFn: async (action: "create" | "replace" | "revoke") => unwrap(await updateReportLink(academyId, recordId, action)),
    onSuccess: (data, action) => {
      client.setQueryData(key, data);
      if (action !== "create") toast.success(action === "replace" ? "Link replaced" : "Link revoked");
    },
    onError: error => toast.error(error.message),
  });
  const copy = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success("Link copied"), () => toast.error("Couldn’t copy the link"));

  return (
    <section className="space-y-3" aria-labelledby="report-link">
      <h3 id="report-link" className="text-sm font-medium">Private link</h3>
      {link.isPending && <Skeleton className="h-9 w-full" />}
      {link.isError && (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          {link.error.message}
          <Button variant="outline" size="sm" onClick={() => void link.refetch()}>Retry</Button>
        </div>
      )}
      {link.data && (link.data.link ? (
        <>
          <Input readOnly value={link.data.link.url} aria-label="Report link" dir="ltr" onFocus={event => event.currentTarget.select()} />
          {!link.data.available && <p role="status" className="text-sm text-muted-foreground">Unavailable while the student is archived or the year is closed.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => copy(link.data.link!.url)}>
              <HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Copy
            </Button>
            <Button size="sm" variant="outline" disabled={change.isPending || !link.data.available} onClick={() => setConfirm("replace")}>Replace</Button>
            <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => setConfirm("revoke")}>Revoke</Button>
          </div>
        </>
      ) : link.data.available ? (
        <Button size="sm" disabled={change.isPending} onClick={() => change.mutate("create")}>
          <HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Create link
        </Button>
      ) : <p role="status" className="text-sm text-muted-foreground">Unavailable while the student is archived or the year is closed.</p>)}

      <AlertDialog open={confirm !== null} onOpenChange={value => { if (!value) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "replace" ? "Replace this link?" : "Revoke this link?"}</AlertDialogTitle>
            <AlertDialogDescription>The current link stops working immediately.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirm) change.mutate(confirm); setConfirm(null); }}>{confirm === "replace" ? "Replace" : "Revoke"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function ConsentSection({ academyId, recordId }: { academyId: string; recordId: string }) {
  const client = useQueryClient();
  const key = parentReportKeys.consent(academyId, recordId);
  const consent = useQuery({ queryKey: key, queryFn: async () => unwrap(await fetchParentConsent(academyId, recordId)), staleTime: 0 });
  const save = useMutation({
    mutationFn: async (optedIn: boolean) => unwrap(await updateParentConsent(academyId, recordId, optedIn)),
    onSuccess: data => client.setQueryData(key, data),
    onError: error => toast.error(error.message),
  });
  return (
    <section className="space-y-3">
      {consent.isPending && <Skeleton className="h-6 w-full" />}
      {consent.isError && (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          {consent.error.message}
          <Button variant="outline" size="sm" onClick={() => void consent.refetch()}>Retry</Button>
        </div>
      )}
      {consent.data && (
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="parent-whatsapp" className="flex flex-col items-start gap-0.5">
            <span>WhatsApp updates</span>
            <span dir="ltr" className="text-xs font-normal text-muted-foreground">{consent.data.phone}</span>
          </Label>
          <Switch id="parent-whatsapp" checked={consent.data.optedIn} disabled={save.isPending} onCheckedChange={value => save.mutate(value)} />
        </div>
      )}
    </section>
  );
}
