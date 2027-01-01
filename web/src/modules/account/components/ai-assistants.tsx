import { useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { AiChat02Icon, Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import { MonoAnthropic, MonoGooglegemini, MonoOpenai, type BrandIcon } from "@/components/shared/brands";
import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsRow } from "@/components/shared/settings-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/modules/auth";
import { disconnectAiAssistant, loadAiAssistants, type AiConnection } from "../ai-assistants";
import { useTimeFormat } from "../preferences";
import { formatClock } from "../time-format";

/** The assistant's provider mark, from its client label; other assistants get the generic AI icon. */
const PROVIDERS: { match: RegExp; Icon: (props: BrandIcon) => ReactNode }[] = [
  { match: /chatgpt|openai/i, Icon: MonoOpenai },
  { match: /claude|anthropic/i, Icon: MonoAnthropic },
  { match: /gemini|google/i, Icon: MonoGooglegemini },
];

function ProviderIcon({ label }: { label: string }) {
  const Icon = PROVIDERS.find(provider => provider.match.test(label))?.Icon;
  return (
    <span aria-hidden="true" className={`flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/60 ${Icon ? "text-foreground" : "text-muted-foreground"}`}>
      {Icon ? <Icon className="size-[1.125rem]" /> : <HugeiconsIcon icon={AiChat02Icon} strokeWidth={1.5} className="size-5" />}
    </span>
  );
}

export const aiAssistantsKey = (userId: string) => ["account", "ai-assistants", userId] as const;

export function useAiAssistants(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: aiAssistantsKey(user?.id ?? "none"), enabled: enabled && !!user,
    queryFn: async () => {
      const result = await loadAiAssistants();
      if (!result.ok) throw new Error(result.message);
      if (result.userId !== user?.id) throw new Error("Your account changed. Reload this page.");
      return result.value;
    },
  });
}

/**
 * Account → AI assistants: the MCP server address to add in ChatGPT or another MCP client, and the member's active
 * connections, each with Disconnect. Connections last at most an hour; reconnecting from the assistant renews them.
 */
export function AiAssistantSettings() {
  const query = useAiAssistants(), client = useQueryClient(), { user } = useAuth();
  const { format } = useTimeFormat();
  const [copied, setCopied] = useState(false);
  const [disconnecting, setDisconnecting] = useState<AiConnection | null>(null);
  const [busy, setBusy] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const data = query.data;

  async function copyAddress() {
    if (!data?.serverUrl) return;
    try { await copyText(data.serverUrl, document.body); } catch { toast.error("Couldn’t copy the address."); return; }
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);
  }
  async function disconnect() {
    if (!disconnecting || busy) return;
    setBusy(true);
    try {
      const result = await disconnectAiAssistant(disconnecting.id);
      if (!result.ok) { toast.error(result.message); return; }
      toast.success(`${disconnecting.clientLabel} disconnected`);
      setDisconnecting(null);
      await client.invalidateQueries({ queryKey: aiAssistantsKey(user?.id ?? "none") });
    } catch { toast.error("Couldn’t disconnect this assistant. Try again."); }
    finally { setBusy(false); }
  }
  const time = (value: string) => { const date = new Date(value); return formatClock(date.getHours() * 60 + date.getMinutes(), format); };

  if (query.isError) {
    return (
      <SettingsGroup title="AI assistants">
        <div role="alert" className="flex flex-wrap items-center gap-2 px-6 py-5 text-sm text-destructive">
          {query.error.message}<Button size="sm" variant="outline" onClick={() => void query.refetch()}>Retry</Button>
        </div>
      </SettingsGroup>
    );
  }
  if (!data) return null;
  return <>
    <SettingsGroup title="AI assistants">
      <SettingsRow id="mcp-server" title="Server address" description={data.available ? "Add it to ChatGPT or another assistant as an MCP server." : "AI assistant connections aren’t available here yet."}>
        {data.serverUrl && (
          <div className="flex max-w-72 items-center gap-1">
            <code dir="ltr" className="min-w-0 truncate rounded-md bg-muted/60 px-2 py-1.5 text-xs">{data.serverUrl}</code>
            <Tooltip delayDuration={400}>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label="Copy server address" onClick={() => void copyAddress()}>
                  <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{copied ? "Copied" : "Copy"}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </SettingsRow>
    </SettingsGroup>
    <SettingsGroup title="Connected assistants">
      {data.connections.length === 0
        ? <p className="px-6 py-5 text-sm text-muted-foreground">No connected assistants</p>
        : data.connections.map(connection => (
          <div key={connection.id} className="flex min-h-16 items-center gap-3 px-6 py-4">
            <ProviderIcon label={connection.clientLabel} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="truncate text-sm font-medium"><span dir="auto">{connection.clientLabel}</span>{connection.academyName && <> · <span dir="auto">{connection.academyName}</span></>}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary" className="text-muted-foreground">{connection.canEditDrafts ? "Can edit drafts" : "Read only"}</Badge>
                <span>Connected {time(connection.connectedAt)} · Ends {time(connection.expiresAt)}</span>
              </div>
            </div>
            <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setDisconnecting(connection)}>Disconnect</Button>
          </div>
        ))}
    </SettingsGroup>
    <AlertDialog open={Boolean(disconnecting)} onOpenChange={open => { if (!open && !busy) setDisconnecting(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Disconnect {disconnecting?.clientLabel}?</AlertDialogTitle>
          <AlertDialogDescription>It stops working right away. You can connect it again from the assistant.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={event => { event.preventDefault(); void disconnect(); }}>Disconnect</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
