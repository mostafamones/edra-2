import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { AlertCircleIcon, Clock01Icon, SentIcon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";

import { WhatsappOutlineIcon } from "@/components/shared/brands/outline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import Link from "@/components/shared/link";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCanonicalHref } from "@/modules/navigation";

import { fetchMessageCounts } from "../actions";
import { parentReportKeys } from "../queries";
import type { MessageSettings } from "../sender.server";

const SETTINGS = "/app/manage/notifications";

type Tone = "ok" | "warn" | "bad" | "muted";
const TONES: Record<Tone, string> = {
  ok: "border-emerald-500/30 text-emerald-700 dark:text-emerald-400", warn: "border-amber-500/30 text-amber-700 dark:text-amber-400",
  bad: "border-red-500/30 text-red-700 dark:text-red-400", muted: "text-muted-foreground",
}

function senderState(settings: MessageSettings): { name: string; status: string; tone: Tone } {
  const account = settings.provider === "own" ? settings.account : null;
  if (account) {
    const name = account.verifiedName ?? account.displayPhone ?? "Your account";
    return account.health === "paused" ? { name, status: "Paused", tone: "bad" } : { name, status: "Connected", tone: "ok" };
  }
  if (settings.delivery === "live") return { name: "Edra", status: "Connected", tone: "ok" };
  if (settings.delivery === "test") return { name: "Edra", status: "Test mode", tone: "warn" };
  return { name: "Edra", status: "Not sending", tone: "bad" };
}

/** Parent updates facts card, like the record headers: the sender and the last 7 days of delivery (sent, failed, waiting). */
export function MessagesSummary({ academyId, settings }: { academyId: string; settings: MessageSettings }) {
  const href = useCanonicalHref();
  const counts = useQuery({
    queryKey: parentReportKeys.counts(academyId),
    queryFn: async () => { const result = await fetchMessageCounts(academyId); if (!result.ok) throw new Error(result.message); return result.data; },
    staleTime: 30_000,
  });
  const sender = senderState(settings);
  // Every value sits on one 24px line, so the four facts line up whatever they hold.
  const line = "flex h-6 items-center gap-2 text-base font-semibold tabular-nums";
  const num = (value: number | undefined) => <span className={line}>{counts.isPending ? <Skeleton className="h-4 w-6" /> : value ?? "—"}</span>;
  return (
    <Card className="w-full flex-row items-center gap-6 px-5 py-5 max-md:flex-col max-md:items-stretch">
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
        <Fact icon={WhatsappOutlineIcon} label="Sender">
          <span className={line}><span className="truncate">{sender.name}</span><Badge variant="outline" className={TONES[sender.tone]}>{sender.status}</Badge></span>
        </Fact>
        <Fact icon={SentIcon} label="Sent">{num(counts.data?.sent)}</Fact>
        <Fact icon={AlertCircleIcon} label="Failed">{num(counts.data?.failed)}</Fact>
        <Fact icon={Clock01Icon} label="Waiting">{num(counts.data?.waiting)}</Fact>
      </div>
      <Button variant="outline" size="sm" asChild><Link href={href(SETTINGS)}>Manage</Link></Button>
    </Card>
  );
}

/** One fact, like the record headers' facts but with the icon centred on a tight label and value. */
function Fact({ icon, label, children }: { icon: IconSvgElement; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <HugeiconsIcon icon={icon} size={20} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <dl className="min-w-0 flex-1">
        <dt className="text-xs leading-4 text-muted-foreground">{label}</dt>
        <dd className="min-w-0">{children}</dd>
      </dl>
    </div>
  );
}
