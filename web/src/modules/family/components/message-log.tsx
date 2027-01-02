import { Fragment, useState } from "react";
import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArrowDown01Icon, Message01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { SettingsSkeleton, SkeletonTable } from "@/components/shared/settings-skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatAcademyDateTime } from "@/lib/academy-time";
import type { AcademyEntry } from "@/modules/academies";

import { fetchMessages, retryParentMessage } from "../actions";
import type { ParentMessage } from "../messages.server";
import { parentReportKeys } from "../queries";

const KIND: Record<ParentMessage["kind"], string> = {
  present: "Present", late: "Late", absence: "Absence", absence_correction: "Absence correction", recovery: "Recovery", result: "Result", result_correction: "Score correction",
};
const STATUS: Record<ParentMessage["status"], { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  queued: { label: "Pending", variant: "outline" },
  sending: { label: "Pending", variant: "outline" },
  accepted: { label: "Sent", variant: "secondary" },
  sent: { label: "Sent", variant: "secondary" },
  delivered: { label: "Delivered", variant: "secondary" },
  read: { label: "Read", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
  uncertain: { label: "Uncertain", variant: "outline" },
  stopped: { label: "Stopped", variant: "outline" },
};
const REASON: Record<string, string> = {
  session_archived: "Session archived", number_changed: "Parent number changed", consent_withdrawn: "Opt-in withdrawn",
  disabled: "Updates turned off", development: "Development academy", corrected: "Absence corrected before sending", lease_expired: "No response from provider",
};

export function messageLogOptions(academyId: string) {
  return infiniteQueryOptions({
    queryKey: parentReportKeys.messages(academyId),
    initialPageParam: null as { before: string; beforeId: string } | null,
    queryFn: async ({ pageParam }) => { const result = await fetchMessages(academyId, pageParam); if (!result.ok) throw new Error(result.message); return result.data; },
    getNextPageParam: last => last.items.length < 25 ? null : { before: last.items.at(-1)!.createdAt, beforeId: last.items.at(-1)!.id },
    staleTime: 0,
  });
}

/** Message log: every staff role sees delivery status; managers also see recipients, attempts and retries. */
export function MessageLog({ academy }: { academy: AcademyEntry }) {
  const client = useQueryClient();
  const key = parentReportKeys.messages(academy.id);
  const pages = useInfiniteQuery(messageLogOptions(academy.id));
  const [open, setOpen] = useState<string | null>(null);
  const retry = useMutation({
    mutationFn: async (id: string) => { const result = await retryParentMessage(academy.id, id); if (!result.ok) throw new Error(result.message); },
    onSuccess: () => { toast.success("Retry queued"); void client.invalidateQueries({ queryKey: key }); },
    onError: error => toast.error(error.message),
  });

  if (pages.isPending) {
    return (
      <SettingsSkeleton label="Loading message log">
        <SkeletonTable columns={[
          { label: "Student", width: "w-32" }, { label: "Update", width: "w-28" },
          { label: "Status", width: "w-16" }, { label: "Created", width: "w-28" },
        ]} />
      </SettingsSkeleton>
    );
  }
  if (pages.isError) {
    return (
      <Alert variant="destructive">
        <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
        <AlertTitle>Couldn’t load the message log</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 break-words">{pages.error.message}</span>
          <Button variant="outline" size="sm" disabled={pages.isFetching} onClick={() => void pages.refetch()}>Try again</Button>
        </AlertDescription>
      </Alert>
    );
  }
  const manager = pages.data.pages[0]?.canManage ?? false;
  const items = pages.data.pages.flatMap(page => page.items);
  if (!items.length) {
    return (
      <Empty className="rounded-lg border border-dashed">
        <EmptyHeader>
          <EmptyMedia variant="icon"><HugeiconsIcon icon={Message01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
          <EmptyTitle>No parent messages yet</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Update</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              {manager && <TableHead className="w-10"><span className="sr-only">Details</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map(item => (
              <Fragment key={item.id}>
                <TableRow>
                  <TableCell dir="auto" className="font-medium">{item.studentName}</TableCell>
                  <TableCell><span className="block">{KIND[item.kind]}</span><span dir="auto" className="text-xs text-muted-foreground">{item.title}</span></TableCell>
                  <TableCell><Badge variant={STATUS[item.status].variant}>{STATUS[item.status].label}</Badge></TableCell>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatAcademyDateTime(item.createdAt)}</TableCell>
                  {manager && (
                    <TableCell>
                      <Button variant="ghost" size="icon-sm" aria-label="Details" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>
                        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} className={open === item.id ? "rotate-180" : undefined} aria-hidden="true" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
                {manager && open === item.id && (
                  <TableRow>
                    <TableCell colSpan={5} className="bg-muted/30">
                      <Diagnostics item={item} retrying={retry.isPending} onRetry={() => retry.mutate(item.id)} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </div>
      {pages.hasNextPage && (
        <Button variant="outline" size="sm" className="self-center" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>Load more</Button>
      )}
    </div>
  );
}

function Diagnostics({ item, retrying, onRetry }: { item: ParentMessage; retrying: boolean; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>Recipient <span dir="ltr" className="font-medium">{item.recipient}</span>{item.reason && <> · {REASON[item.reason] ?? item.reason}</>}</p>
      {item.attempts?.length ? (
        <ul className="space-y-1">
          {item.attempts.map(attempt => (
            <li key={attempt.attempt} className="text-muted-foreground">
              Attempt {attempt.attempt} to <span dir="ltr">{attempt.recipient}</span> · {formatAcademyDateTime(attempt.requestedAt)} · {attempt.outcome}
              {attempt.errorCode && <> · {attempt.errorCode}{attempt.errorDetail && `: ${attempt.errorDetail}`}</>}
            </li>
          ))}
        </ul>
      ) : <p className="text-muted-foreground">Not attempted</p>}
      {item.retryable && <Button size="sm" variant="outline" className="self-start" disabled={retrying} onClick={onRetry}>Retry</Button>}
    </div>
  );
}
