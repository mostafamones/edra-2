import { useState } from "react";
import { MinusSignIcon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import type { useConcernLifecycle } from "../commands";
import { CONCERN_LIMITS } from "../contracts";
import { useConcernLinks, type ConcernScope } from "../queries";
import { addRecord, recordKey, recordRef } from "../records";
import type { ConcernLink, ConcernMessage } from "../validation";
import { ConcernFeedback } from "./feedback";
import { ConcernIconButton } from "./icon-button";
import { RecordCard } from "./record-card";
import { RecordPicker } from "./record-picker";
import { useConcernAttempt } from "./use-attempt";

/**
 * Concern settings for participating management while a formal concern is ongoing: its linked records, records already
 * shared in this conversation, and any other record. Changes are kept here until Save, which applies them together.
 */
export function ConcernRecordSettings({ scope, concernId, lifecycle, messages, onDone }: {
  scope: ConcernScope; concernId: string; lifecycle: ReturnType<typeof useConcernLifecycle>; messages: ConcernMessage[]; onDone: () => void;
}) {
  const links = useConcernLinks(scope, concernId);
  const [draft, setDraft] = useState<ConcernLink[] | null>(null);
  const attempt = useConcernAttempt();
  if (links.isLoading) return <ConcernFeedback>Loading records…</ConcernFeedback>;
  if (!links.data) return <ConcernFeedback retry={() => void links.refetch()}>Could not load linked records</ConcernFeedback>;
  const saved = links.data;
  const current = draft ?? saved;
  const chosen = new Set(current.map(recordKey));
  const shared = new Map<string, ConcernLink>();
  for (const message of messages) {
    if (message.deletedAt) continue;
    for (const record of message.records) if (record.kind !== "submission" && record.kind !== "result" && record.label !== null && !chosen.has(recordKey(record))) shared.set(recordKey(record), record);
  }
  const full = current.length >= CONCERN_LIMITS.recordsPerConcern;
  const locked = attempt.pending || attempt.uncertain;
  const add = (record: ConcernLink) => { setDraft(previous => addRecord(previous ?? saved, record, CONCERN_LIMITS.recordsPerConcern)); };
  const remove = (record: ConcernLink) => setDraft(current.filter((item) => recordKey(item) !== recordKey(record)));
  const before = new Set(saved.map(recordKey));
  const additions = current.filter((record) => !before.has(recordKey(record))).map(recordRef);
  const removals = saved.filter((record) => !chosen.has(recordKey(record))).map(recordRef);
  const changed = additions.length + removals.length > 0;
  const save = () => void attempt.run(async () => {
    const result = await lifecycle.updateLinks(additions, removals);
    return result.ok ? { ok: true as const } : result;
  }, () => { setDraft(null); onDone(); });
  const row = (record: ConcernLink, on: boolean) => <li key={recordKey(record)} className="flex items-stretch gap-2">
    <RecordCard academyId={scope.academyId} record={record} variant="inline" className="h-[3.375rem] max-w-none flex-1" />
    <ConcernIconButton label={`${on ? "Remove" : "Add"} ${record.label ?? "unavailable record"}`} icon={on ? MinusSignIcon : PlusSignIcon}
      variant="outline" className="size-[3.375rem] rounded-lg" disabled={locked || (!on && full)} onClick={() => on ? remove(record) : add(record)} />
  </li>;
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-3">
      <section className="space-y-2" aria-labelledby="concern-records">
        <div className="flex items-center justify-between gap-2">
          <h3 id="concern-records" className="text-sm font-medium">Linked records · {current.length}</h3>
          <RecordPicker scope={scope} concernId={concernId} chosen={current} onPick={add}>
            <Button type="button" size="sm" variant="ghost" disabled={locked || full}>
              <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Link a record
            </Button>
          </RecordPicker>
        </div>
        {current.length ? <ul className="space-y-2">{current.map((record) => row(record, true))}</ul>
          : <p className="text-sm text-muted-foreground">No linked records</p>}
      </section>
      {shared.size > 0 && <section className="space-y-2" aria-labelledby="concern-shared-records">
        <h3 id="concern-shared-records" className="text-sm font-medium">From this conversation</h3>
        <ul className="space-y-2">{[...shared.values()].map((record) => row(record, false))}</ul>
      </section>}
    </div>
    {attempt.failure && <div role="alert" className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm text-destructive">
      <span>{attempt.failure.message}</span>{attempt.uncertain && <Button type="button" size="sm" variant="outline" onClick={attempt.retry}>Retry</Button>}
    </div>}
    <div className="flex shrink-0 justify-end gap-2 border-t px-4 py-3">
      <Button type="button" variant="ghost" disabled={attempt.pending} onClick={() => { setDraft(null); attempt.reset(); onDone(); }}>Cancel</Button>
      <Button type="button" disabled={!changed || locked} onClick={save}>{attempt.pending ? "Saving…" : "Save"}</Button>
    </div>
  </div>;
}
