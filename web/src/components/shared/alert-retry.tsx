import { useRef, useState } from "react";
import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { Flag02Icon, RefreshIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { newUuid } from "@/lib/uuid";
import { reportAlert } from "@/modules/reports";

const reportErrors = {
  unauthenticated: "Sign in to report this issue.",
  limit: "Too many reports. Try again later.",
  unavailable: "Couldn’t send the report. Try again.",
};

export function AlertRetry({
  onClick,
  disabled,
  label = "Retry",
  source,
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  source: string;
}) {
  const router = useRouter<AnyRouter>({ warn: false });
  const reportId = useRef<string>(null);
  const sending = useRef(false);
  const [status, setStatus] = useState<"ready" | "sending" | "sent">("ready");
  const reportLabel = status === "sent" ? "Report sent" : status === "sending" ? "Sending report…" : "Report issue";

  async function sendReport() {
    if (!router || sending.current || status === "sent") return;
    sending.current = true;
    setStatus("sending");
    try {
      reportId.current ??= newUuid();
      const result = await reportAlert({ data: {
        id: reportId.current,
        route: router.state.matches.at(-1)?.routeId ?? "/",
        source,
      } });
      if (result !== "saved") {
        toast.error(reportErrors[result]);
        setStatus("ready");
        return;
      }
      setStatus("sent");
      toast.success("Report sent");
    } catch {
      setStatus("ready");
      toast.error(reportErrors.unavailable);
    } finally {
      sending.current = false;
    }
  }

  return <span data-alert-retry>
    <TooltipProvider delayDuration={300}>
      {router && <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" className="text-current" aria-label={reportLabel} disabled={status !== "ready"} onClick={sendReport}>
            <HugeiconsIcon icon={status === "sent" ? Tick02Icon : Flag02Icon} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{reportLabel}</TooltipContent>
      </Tooltip>}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" className="text-current" aria-label={label} disabled={disabled} onClick={onClick}>
            <HugeiconsIcon icon={RefreshIcon} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  </span>;
}
