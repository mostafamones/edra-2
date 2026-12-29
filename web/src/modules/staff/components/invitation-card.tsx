import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Call02Icon, Cancel01Icon, Copy01Icon, MailAdd01Icon, MoreHorizontalIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { copyInvitationLink } from "../clipboard";
import { ROW_ACTIONS } from "./row-actions";
import { ROLE_LABELS, STATUS_LABELS, displayStaffPhone, formatDate } from "../format";
import type { InvitationRow } from "../types";

const COPIED_HOLD_MS = 4000;

/** An invitation card; settled (accepted, revoked or expired) invitations are faded. Copy runs in the background and shows a copied state. */
export function InvitationCard({ row, onRevoke }: {
  row: InvitationRow;
  onRevoke: (row: InvitationRow) => void;
}) {
  const [copied, setCopied] = useState(false);
  const copyLocked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copyLink(container: HTMLElement) {
    // Hold the copied state for a few seconds to rate-limit repeat copies.
    if (copyLocked.current) return;
    if (!row.invitationLink) {
      toast.error("The link couldn’t be loaded. Refresh the page and try again.");
      return;
    }
    copyLocked.current = true;
    try {
      await copyInvitationLink(row.invitationLink, container);
      setCopied(true);
      timer.current = setTimeout(() => {
        copyLocked.current = false;
        setCopied(false);
      }, COPIED_HOLD_MS);
    } catch {
      copyLocked.current = false;
      toast.error("The link couldn’t be copied. Check your browser’s clipboard permissions and try again.");
    }
  }

  const live = row.status === "pending";
  const lastChange = row.status === "accepted" && row.acceptedAt ? row.acceptedAt
    : row.status === "revoked" && row.revokedAt ? row.revokedAt : row.expiresAt;

  return (
    <div className="group/row flex items-center gap-3 px-4 py-3">
      <div className={cn("flex min-w-0 flex-1 items-center gap-3", !live && "opacity-60")}>
        <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <HugeiconsIcon strokeWidth={1.5} icon={MailAdd01Icon} className="size-5" aria-hidden="true" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
            <HugeiconsIcon strokeWidth={1.5} icon={Call02Icon} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span dir="ltr" className="truncate">{displayStaffPhone(row.phone)}</span>
          </h3>
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary" className="shrink-0 text-muted-foreground">{ROLE_LABELS[row.role]}</Badge>
            {!live && <Badge variant="outline" className="shrink-0 text-muted-foreground">{STATUS_LABELS[row.status]}</Badge>}
            <span dir="auto" className="truncate">{live || row.status === "expired" ? "Expires" : "Updated"} {formatDate(lastChange)} · By {row.createdByName ?? "—"}</span>
          </div>
        </div>
      </div>
      {row.canManage && live && (
        <div className={ROW_ACTIONS}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label={`Actions for ${displayStaffPhone(row.phone)}`}>
              <HugeiconsIcon strokeWidth={1.5} icon={MoreHorizontalIcon} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={copied} onClick={(event) => void copyLink(event.currentTarget)} onSelect={(event) => event.preventDefault()}>
              {copied ? <HugeiconsIcon strokeWidth={1.5} icon={Tick02Icon} className="text-emerald-500!" /> : <HugeiconsIcon strokeWidth={1.5} icon={Copy01Icon} />}
              {copied ? "Copied" : "Copy link"}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => onRevoke(row)}><HugeiconsIcon strokeWidth={1.5} icon={Cancel01Icon} />Revoke</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
      )}
    </div>
  );
}
