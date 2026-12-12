import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, Cancel01Icon, CheckmarkCircle02Icon, FolderLibraryIcon } from "@hugeicons/core-free-icons";
import { QueryContent } from "@/components/shared/query-content";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { BankCollection, BankPayload, BankSummary } from "./bank-contract";
import { useBankBrowse } from "./browse";
import { CollectionPicker } from "./collections";
import { BankBreadcrumb, DocumentSectionsStrip, FolderGroupGrid, locationEqual, RootFolderStrip, type BankLocation } from "./folders";
import { QuestionPreview } from "./preview";
import { BankSearch, QuestionList, type GroupBy } from "./question-list";
import { bankDetailOptions, collectionsOptions, questionTitle, type BankScope } from "./queries";

export type { BankScope } from "./queries";

type HistoryEntry = { location: BankLocation; text: string };

/** Drive-style saved-question picker modal for an assessment part: browse folders, multi-select, preview, then add in one batch. */
export function SavedBank({
  scope, title, disabled, remaining, fit, checkDetail, onCommit,
}: {
  scope: BankScope;
  title?: string;
  disabled?: boolean;
  remaining?: number;
  fit?: (row: BankSummary) => string | null;
  checkDetail?: (question: BankPayload) => string | null;
  onCommit: (ids: string[], close: () => void) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled}>
          <HugeiconsIcon icon={FolderLibraryIcon} strokeWidth={1.5} />Add from Question Bank
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[min(86svh,46rem)] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="shrink-0 border-b px-6 py-4 pr-14">
          <DialogTitle className="truncate">{title ? `Add to ${title}` : "Add from Question Bank"}</DialogTitle>
          <DialogDescription className="sr-only">Browse folders, select saved questions, and add copies to this part.</DialogDescription>
        </DialogHeader>
        {open && (
          <SavedQuestions
            scope={scope}
            remaining={remaining}
            fit={fit}
            checkDetail={checkDetail}
            onCommit={onCommit}
            close={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SavedQuestions({
  scope, remaining, fit, checkDetail, onCommit, close,
}: {
  scope: BankScope;
  remaining?: number;
  fit?: (row: BankSummary) => string | null;
  checkDetail?: (question: BankPayload) => string | null;
  onCommit: (ids: string[], close: () => void) => Promise<string | null>;
  close: () => void;
}) {
  const browse = useBankBrowse(scope);
  const collections = useQuery(collectionsOptions(scope));
  const [location, setLocation] = useState<BankLocation>({ kind: "root" });
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  // Preserve selection order across folders, search, and pagination.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState<BankSummary | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const detail = useQuery({ ...bankDetailOptions(scope, previewing?.id ?? ""), enabled: !!previewing });
  const list = collections.data?.collections ?? [];
  const current = location.kind === "collection" ? list.find(c => c.id === location.id) : undefined;
  const childSections = current?.kind === "source_document"
    ? list.filter(c => c.kind === "source_section" && c.parentId === current.id)
    : [];

  const effectiveGroupBy: GroupBy = current?.kind === "source_document" || current?.kind === "source_section" ? "page" : "document";

  function applyLocation(next: BankLocation, nextText?: string) {
    setLocation(next);
    if (nextText !== undefined) browse.setText(nextText);
    if (next.kind === "collection") browse.setCollection(next.id);
    else if (next.kind === "root" || next.kind === "all") browse.setCollection(null);
  }

  function navigate(next: BankLocation, options?: { keepSearch?: boolean }) {
    if (locationEqual(location, next)) return;
    setHistory(prev => [...prev.slice(-24), { location, text: browse.text }]);
    applyLocation(next, options?.keepSearch ? undefined : "");
  }

  function goBack() {
    const previous = history.at(-1);
    if (!previous) { applyLocation({ kind: "root" }, ""); return; }
    setHistory(prev => prev.slice(0, -1));
    applyLocation(previous.location, previous.text);
  }

  function chooseCollection(collection: BankCollection | null) {
    navigate(collection ? { kind: "collection", id: collection.id } : { kind: "all" });
  }

  function toggleSelect(id: string, on: boolean) {
    setError(null);
    setSelectedIds(prev => {
      if (on) {
        if (prev.includes(id)) return prev;
        if (remaining !== undefined && prev.length >= remaining) {
          setError(`This part can hold ${remaining} more ${remaining === 1 ? "question" : "questions"}.`);
          return prev;
        }
        return [...prev, id];
      }
      return prev.filter(item => item !== id);
    });
  }

  async function handleCommit() {
    if (submitting || selectedIds.length === 0) return;
    setSubmitting(true);
    setError(null);
    const message = await onCommit(selectedIds, close);
    setSubmitting(false);
    if (message) setError(message);
  }

  const previewMismatch = previewing && detail.data && checkDetail ? checkDetail(detail.data.payload) : previewing && fit ? fit(previewing) : null;
  const previewSelected = previewing ? selectedSet.has(previewing.id) : false;

  return (
    <>
      <div className="flex shrink-0 flex-col gap-2.5 border-b px-6 py-3">
        {location.kind !== "root" && (
          <BankBreadcrumb
            location={location}
            collections={list}
            canGoBack={history.length > 0}
            onBack={goBack}
            onNavigate={next => navigate(next)}
          />
        )}
        {location.kind !== "group" && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 sm:max-w-sm"><BankSearch browse={browse} id="qb-picker-search" /></div>
            <CollectionPicker
              collections={list}
              total={collections.data?.total ?? browse.total}
              activeId={browse.collectionId}
              disabled={collections.isPending && !collections.data}
              onChoose={chooseCollection}
            />
            {location.kind === "collection" && browse.query && (
              <Button type="button" variant="ghost" size="sm" className="self-start text-muted-foreground sm:self-auto"
                onClick={() => navigate({ kind: "all" }, { keepSearch: true })}>
                Search all questions
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className={cn(
          "flex min-w-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-6 py-4",
          previewing && "hidden lg:flex",
        )}>
          {location.kind === "root" && !browse.query ? (
            <RootFolderStrip
              collections={list}
              totalCount={collections.data?.total}
              onOpenAll={() => navigate({ kind: "all" })}
              onOpenGroup={group => navigate({ kind: "group", group })}
            />
          ) : location.kind === "group" ? (
            <FolderGroupGrid
              key={location.group}
              group={location.group}
              collections={list}
              onOpenCollection={collection => navigate({ kind: "collection", id: collection.id })}
            />
          ) : (
            <>
              {current?.kind === "source_document" && childSections.length > 0 && !browse.query && (
                <DocumentSectionsStrip
                  documentName={current.name}
                  sections={childSections}
                  onOpenSection={section => navigate({ kind: "collection", id: section.id })}
                />
              )}
              <QuestionList
                browse={browse}
                activeId={previewing?.id}
                selected={selectedSet}
                onSelect={toggleSelect}
                onOpen={row => {
                  const mismatch = fit ? fit(row) : null;
                  if (mismatch) setPreviewing(row);
                  else toggleSelect(row.id, !selectedSet.has(row.id));
                }}
                onPreview={setPreviewing}
                fit={fit}
                collections={list}
                groupBy={effectiveGroupBy}
                onBroadenSearch={location.kind === "collection" && browse.query ? () => navigate({ kind: "all" }, { keepSearch: true }) : undefined}
              />
            </>
          )}
        </div>

        {previewing && (
          <aside aria-label="Question preview" className="flex min-h-0 w-full flex-col bg-muted/15 lg:w-[26rem] lg:shrink-0 lg:border-s">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
              <Button type="button" size="sm" variant="ghost" className="-ms-2 lg:hidden" onClick={() => setPreviewing(undefined)}>
                <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />Back to questions
              </Button>
              <span className="hidden min-w-0 truncate text-sm font-medium lg:inline" dir="auto">
                {questionTitle(previewing.printedNumber)}
              </span>
              <div className="ms-auto flex items-center gap-1.5">
                {!previewMismatch && (
                  <Button type="button" size="xs" variant={previewSelected ? "secondary" : "outline"}
                    onClick={() => toggleSelect(previewing.id, !previewSelected)}>
                    {previewSelected && <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.5} />}
                    {previewSelected ? "Selected" : "Select"}
                  </Button>
                )}
                <Button type="button" size="icon-xs" variant="ghost" aria-label="Close preview" className="hidden lg:inline-flex"
                  onClick={() => setPreviewing(undefined)}>
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
              {previewMismatch && (
                <p role="status" className="mb-4 rounded-lg border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  {previewMismatch}
                </p>
              )}
              <QueryContent query={detail} label="question" isEmpty={() => false} emptyTitle="">
                {data => <QuestionPreview detail={data} collections={list} academySlug={scope.academySlug} />}
              </QueryContent>
            </div>
          </aside>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-background px-6 py-3.5">
        <div className="min-w-0 flex-1">
          {error ? (
            <p role="alert" className="text-sm text-destructive">{error}</p>
          ) : selectedIds.length > 0 ? (
            <div className="flex items-center gap-2">
              <span role="status" className="text-sm font-medium tabular-nums">
                {selectedIds.length} selected
              </span>
              <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" disabled={submitting}
                onClick={() => { setSelectedIds([]); setError(null); }}>
                Clear
              </Button>
            </div>
          ) : remaining !== undefined ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {remaining === 0 ? "This part is full" : `${remaining} ${remaining === 1 ? "slot" : "slots"} remaining`}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="outline" disabled={submitting} onClick={close}>Cancel</Button>
          <Button type="button" disabled={selectedIds.length === 0 || submitting} onClick={() => void handleCommit()}>
            {submitting
              ? "Adding…"
              : selectedIds.length === 1
                ? "Add question"
                : selectedIds.length > 1
                  ? `Add ${selectedIds.length} questions`
                  : "Add to part"}
          </Button>
        </div>
      </div>
    </>
  );
}
