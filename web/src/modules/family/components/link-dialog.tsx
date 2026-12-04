import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, LinkSquare02Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { fetchReportLink, updateReportLink } from "../actions";
import { parentReportKeys } from "../queries";
import type { FamilyResult } from "../types";

const unwrap = <T,>(result: FamilyResult<T>) => { if (!result.ok) throw new Error(result.message); return result.data; };

/** The staff preview opens the exact parent page in a new tab, authorized by staff membership. */
export const parentReportPreviewHref = (academyId: string, recordId: string) => `/invite/report/preview/${academyId}/${recordId}`;

/** Managers: the student's always-present report link, with copy, preview and replace. */
export function ParentReportDialog({ academyId, recordId, open, onOpenChange }: {
  academyId: string; recordId: string; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Parent report</DialogTitle></DialogHeader>
        {open && <LinkBody academyId={academyId} recordId={recordId} />}
      </DialogContent>
    </Dialog>
  );
}

function LinkBody({ academyId, recordId }: { academyId: string; recordId: string }) {
  const client = useQueryClient();
  const key = parentReportKeys.link(academyId, recordId);
  // The secret stays in memory only while the dialog shows it.
  const link = useQuery({ queryKey: key, queryFn: async () => unwrap(await fetchReportLink(academyId, recordId)), staleTime: 0, gcTime: 0 });
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const replace = useMutation({
    mutationFn: async () => unwrap(await updateReportLink(academyId, recordId, "replace")),
    onSuccess: data => { client.setQueryData(key, data); setConfirming(false); setCopied(false); toast.success("Link replaced"); },
    onError: error => toast.error(error.message),
  });
  const url = link.data?.link?.url;
  const copy = () => {
    if (!url) return;
    void navigator.clipboard.writeText(url).then(() => setCopied(true), () => toast.error("Couldn’t copy the link"));
  };

  return (
    <>
      {link.isPending && <Skeleton className="h-9 w-full" />}
      {link.isError && (
        <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
          {link.error.message}<Button variant="outline" size="sm" onClick={() => void link.refetch()}>Retry</Button>
        </div>
      )}
      {link.data && (url ? (
        <InputGroup>
          <InputGroupInput readOnly value={url} aria-label="Report link" dir="ltr" className="truncate" onFocus={event => event.currentTarget.select()} />
          <InputGroupAddon align="inline-end">
            <Tooltip delayDuration={500}>
              <TooltipTrigger asChild>
                <InputGroupButton size="icon-xs" aria-label={copied ? "Copied" : "Copy link"} onClick={copy}>
                  <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} strokeWidth={1.5} aria-hidden="true" />
                </InputGroupButton>
              </TooltipTrigger>
              <TooltipContent>{copied ? "Copied" : "Copy link"}</TooltipContent>
            </Tooltip>
          </InputGroupAddon>
        </InputGroup>
      ) : <p role="status" className="text-sm text-muted-foreground">Unavailable while the student is archived or the year is closed.</p>)}
      {confirming ? (
        <div role="alert" className="flex flex-col gap-3 rounded-lg bg-muted/50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span>The current link stops working.</span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={replace.isPending}>Cancel</Button>
            <Button size="sm" variant="destructive" onClick={() => replace.mutate()} disabled={replace.isPending}>Replace</Button>
          </div>
        </div>
      ) : (
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" disabled={!url || replace.isPending} onClick={() => setConfirming(true)}>Replace link</Button>
          <Button variant="outline" asChild>
            <a href={parentReportPreviewHref(academyId, recordId)} target="_blank" rel="noopener noreferrer">
              <HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Preview
            </a>
          </Button>
        </DialogFooter>
      )}
    </>
  );
}
