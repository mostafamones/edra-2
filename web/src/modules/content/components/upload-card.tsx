import { useSyncExternalStore } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, RefreshIcon } from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCanonicalHref } from "@/modules/navigation";
import { dismissTransfer, readAwayTransfers, startTransfer, subscribeTransfers, type Transfer } from "../transfers";

const NONE: Transfer[] = [];

/** Bordered sidebar cards for the academy's lesson uploads while their editor is not open; nothing otherwise. */
export function UploadCard({ academyId }: { academyId: string }) {
  const all = useSyncExternalStore(subscribeTransfers, readAwayTransfers, () => NONE);
  const shown = all.filter(t => t.academyId === academyId);
  if (!shown.length) return null;
  return <div className="flex flex-col gap-2 group-data-[collapsible=icon]:hidden">{shown.map(t => <Row key={t.key} transfer={t} />)}</div>;
}

function Row({ transfer: t }: { transfer: Transfer }) {
  const href = useCanonicalHref();
  const { setOpenMobile } = useSidebar();
  const failed = t.status === "failed", done = t.status === "done";
  const state = failed ? "Upload failed" : done ? "Uploaded" : t.progress < 99 ? `${t.progress}%` : "Finishing…";
  return (
    <div role={failed ? "alert" : "status"} className="relative flex flex-col gap-1.5 rounded-lg border px-3 py-2.5 text-sm">
      <Link href={href(`/app/content/${t.lessonId}`)} onClick={() => setOpenMobile(false)} className="flex flex-col gap-0.5 rounded-sm outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring/50">
        <span className={`text-xs font-medium tabular-nums ${failed ? "text-destructive" : done ? "text-primary" : "text-muted-foreground"}`}>{state}</span>
        <span dir="auto" className="truncate font-medium">{t.file.name}</span>
      </Link>
      {t.status === "uploading" && <Progress value={t.progress} className="h-1" aria-label={`Uploading ${t.file.name}`} />}
      {(failed || done) && <div className="absolute end-1.5 top-1.5 z-10 flex">
        {failed && <Action label="Retry" icon={RefreshIcon} onClick={() => startTransfer({ academyId: t.academyId, lessonId: t.lessonId, file: t.file, parent: t.parent, id: t.id })} />}
        <Action label="Dismiss" icon={Cancel01Icon} onClick={() => dismissTransfer(t.key)} />
      </div>}
    </div>
  );
}

function Action({ label, icon, onClick }: { label: string; icon: typeof RefreshIcon; onClick: () => void }) {
  return <Tooltip>
    <TooltipTrigger asChild><Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick}><HugeiconsIcon icon={icon} strokeWidth={1.5} aria-hidden="true" /></Button></TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}
