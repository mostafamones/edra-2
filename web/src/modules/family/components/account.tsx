import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, Copy01Icon, Loading03Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";

import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsRow } from "@/components/shared/settings-row";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { publicEnv } from "@/lib/env/public";

import { checkParentSender, disconnectParentSender, updateParentSender } from "../actions";
import type { MessageSettings } from "../sender.server";
import { useSettingsChange } from "./change";
import { ConnectDialog } from "./connect";

const PAUSED: Record<string, string> = {
  190: "The access token expired or was revoked.",
  10: "The token is missing WhatsApp permissions.",
  200: "The token is missing WhatsApp permissions.",
  131031: "WhatsApp locked this account.",
  131042: "The account has a payment problem.",
  133010: "The phone number isn’t registered with WhatsApp.",
  368: "WhatsApp temporarily blocked this account.",
  phone_not_in_account: "The phone number is no longer in this WhatsApp Business Account.",
};

/** The academy's own WhatsApp account: its number, status, Direct Send and delivery receipts. */
export function AccountSettings({ academyId, settings }: { academyId: string; settings: MessageSettings }) {
  const change = useSettingsChange(academyId);
  const account = settings.account!;
  const { canEdit } = settings;
  const busy = change.isPending;
  const paused = account.health === "paused";
  return (
    <div className="flex flex-col gap-3">
      {paused && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
          <AlertTitle>Sending is paused</AlertTitle>
          <AlertDescription>
            <span className="break-words">{PAUSED[account.healthCode ?? ""] ?? account.healthDetail ?? `WhatsApp error ${account.healthCode}`}</span>
          </AlertDescription>
        </Alert>
      )}
      <SettingsGroup title="WhatsApp account" action={canEdit ? (
        <div className="flex items-center gap-2">
          <RemoveAccount busy={busy} onRemove={() => change.mutate(() => disconnectParentSender(academyId))} />
          <ConnectDialog academyId={academyId} account={account} trigger="Update" />
        </div>
      ) : undefined}>
        <SettingsRow title="Number">
          <span className="text-sm" dir="auto">{[account.displayPhone, account.verifiedName].filter(Boolean).join(" · ") || account.phoneNumberId}</span>
        </SettingsRow>
        <SettingsRow title="Status">
          <div className="flex items-center gap-3">
            <Badge variant={paused ? "destructive" : "secondary"}>{paused ? "Paused" : "Connected"}</Badge>
            {canEdit && (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => change.mutate(() => checkParentSender(academyId), {
                onSuccess: next => toast.success(next.account?.health === "paused" ? "Checked. Sending is still paused." : "Account checked"),
              })}>
                {busy && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
                Check now
              </Button>
            )}
          </div>
        </SettingsRow>
        <div>
          <SettingsRow id="direct-send" title="Direct Send">
            {canEdit
              ? <Switch id="direct-send" checked={account.directSend} disabled={busy}
                  onCheckedChange={directSend => change.mutate(() => updateParentSender(academyId, { directSend }))} />
              : <Badge variant={account.directSend ? "default" : "secondary"}>{account.directSend ? "On" : "Off"}</Badge>}
          </SettingsRow>
          {account.directSendRejectedAt && !account.directSend && (
            <p role="status" className="-mt-2 px-6 pb-4 text-sm text-destructive">
              WhatsApp hasn’t enabled Direct Send for this account, so it was turned off on {formatAcademyDateTime(account.directSendRejectedAt)}.
            </p>
          )}
        </div>
        <SettingsRow title="Delivery receipts">
          <div className="flex items-center gap-3">
            <Badge variant={account.webhookReceivedAt ? "secondary" : "outline"}>{account.webhookReceivedAt ? "Receiving" : "Not set up"}</Badge>
            {canEdit && account.webhookKey && account.verifyToken && <ReceiptsDialog webhookKey={account.webhookKey} verifyToken={account.verifyToken} />}
          </div>
        </SettingsRow>
        {account.tokenExpiresAt && (
          <SettingsRow title="Token expires"><span className="text-sm">{formatAcademyDateTime(account.tokenExpiresAt)}</span></SettingsRow>
        )}
      </SettingsGroup>
    </div>
  );
}

function RemoveAccount({ busy, onRemove }: { busy: boolean; onRemove: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button type="button" variant="ghost" size="sm" disabled={busy}>Remove</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this WhatsApp account?</AlertDialogTitle>
          <AlertDialogDescription>Its saved credentials are deleted and updates go back to Edra’s sender.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onRemove}>Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The callback URL and verify token to enter in the academy's Meta app webhook settings. */
function ReceiptsDialog({ webhookKey, verifyToken }: { webhookKey: string; verifyToken: string }) {
  const origin = publicEnv.appOrigin || (typeof window === "undefined" ? "" : window.location.origin);
  const url = `${origin}/api/webhooks/whatsapp/${webhookKey}`;
  return (
    <Dialog>
      <DialogTrigger asChild><Button type="button" variant="outline" size="sm">Set up</Button></DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Delivery receipts</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-4">
          <CopyField id="webhook-url" label="Callback URL" value={url} />
          <CopyField id="webhook-token" label="Verify token" value={verifyToken} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { toast.error("Couldn’t copy. Select the text and copy it."); }
  }
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <InputGroup>
        <InputGroupInput id={id} readOnly value={value} className="font-mono text-xs" onFocus={event => event.currentTarget.select()} />
        <InputGroupAddon align="inline-end">
          <Tooltip>
            <TooltipTrigger asChild>
              <InputGroupButton size="icon-xs" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy()}>
                <HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} aria-hidden="true" />
              </InputGroupButton>
            </TooltipTrigger>
            <TooltipContent>{copied ? "Copied" : "Copy"}</TooltipContent>
          </Tooltip>
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}
