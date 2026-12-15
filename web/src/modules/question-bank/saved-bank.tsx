import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, BookOpen01Icon, Cancel01Icon, CheckmarkCircle02Icon, FolderLibraryIcon, Layers01Icon, Tag01Icon } from "@hugeicons/core-free-icons";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented, type Choice } from "@/components/shared/segmented";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { BankCollection, BankPayload, BankSummary } from "./bank-contract";
import { useBankBrowse } from "./browse";
import { DocumentSectionsStrip, FolderGroupGrid, folderGroupOf, ModalFolderBreadcrumb, type PickerRootTab } from "./folders";
import { QuestionPreview } from "./preview";
import { BankSearch, QuestionList } from "./question-list";
import { bankDetailOptions, collectionsOptions, type BankScope } from "./queries";

export type { BankScope } from "./queries";

const EMPTY_COLLECTIONS: BankCollection[] = [];

const PICKER_TAB_SPECS: { value: PickerRootTab; label: string; icon: typeof BookOpen01Icon }[] = [
  { value: "sources", label: "Sources", icon: BookOpen01Icon },
  { value: "topics", label: "Topics", icon: Tag01Icon },
  { value: "collections", label: "Collections", icon: FolderLibraryIcon },
  { value: "all", label: "All", icon: Layers01Icon },
];

/** Drive-style saved-question picker modal for an assessment part: segmented box folders, clean navigation, multi-select, and full-width preview. */
export function SavedBank({
  scope, title, disabled, iconOnly = false, remaining, fit, checkDetail, onCommit,
}: {
  scope: BankScope;
  title?: string;
  disabled?: boolean;
  iconOnly?: boolean;
  remaining?: number;
  fit?: (row: BankSummary) => string | null;
  checkDetail?: (question: BankPayload) => string | null;
  onCommit: (ids: string[], close: () => void) => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {iconOnly ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="ghost" size="icon-xs" aria-label="Add from Question Bank" disabled={disabled} onClick={() => setOpen(true)}>
              <HugeiconsIcon icon={FolderLibraryIcon} strokeWidth={1.5} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Add from Question Bank</TooltipContent>
        </Tooltip>
      ) : (
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm" disabled={disabled}>
            <HugeiconsIcon icon={FolderLibraryIcon} strokeWidth={1.5} />Add from Question Bank
          </Button>
        </DialogTrigger>
      )}
      <DialogContent showCloseButton={false} className="flex h-[min(86svh,44rem)] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="shrink-0 flex-row items-center justify-between gap-4 border-b px-6 py-3.5">
          <DialogTitle className="min-w-0 truncate">{title ? `Add to ${title}` : "Add from Question Bank"}</DialogTitle>
          <DialogDescription className="sr-only">Browse folders, select saved questions, and add copies to this part.</DialogDescription>
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon-sm" className="-me-2 shrink-0">
              <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />
              <span className="sr-only">Close</span>
            </Button>
          </DialogClose>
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
  const [rootTab, setRootTab] = useState<PickerRootTab>("sources");
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  // Preserve selection order across folders, search, and pagination.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<BankSummary | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const detail = useQuery({ ...bankDetailOptions(scope, previewing?.id ?? ""), enabled: !!previewing });
  const list = collections.data?.collections ?? EMPTY_COLLECTIONS;
  const current = activeCollectionId ? list.find(c => c.id === activeCollectionId) : undefined;
  const childSections = current?.kind === "source_document"
    ? list.filter(c => c.kind === "source_section" && c.parentId === current.id)
    : EMPTY_COLLECTIONS;

  function switchRootTab(next: PickerRootTab, options?: { keepSearch?: boolean }) {
    setActiveCollectionId(null);
    setRootTab(next);
    if (!options?.keepSearch) browse.setText("");
    browse.setCollection(null);
  }

  function openCollection(collection: BankCollection) {
    setRootTab(folderGroupOf(collection.kind));
    setActiveCollectionId(collection.id);
    browse.setText("");
    browse.setCollection(collection.id);
  }

  function toggleSelect(id: string, on: boolean, shiftKey = false) {
    setError(null);
    const visible = (browse.page.data?.rows ?? []).filter(row => !fit || fit(row) === null);
    let targetIds = [id];
    if (shiftKey && anchorId) {
      const from = visible.findIndex(row => row.id === anchorId);
      const to = visible.findIndex(row => row.id === id);
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from];
        targetIds = visible.slice(start, end + 1).map(row => row.id);
      }
    }
    setAnchorId(id);
    setSelectedIds(prev => {
      if (on) {
        const additions = targetIds.filter(item => !prev.includes(item));
        if (additions.length === 0) return prev;
        if (remaining !== undefined && prev.length + additions.length > remaining) {
          const room = Math.max(0, remaining - prev.length);
          setError(`This part can hold ${remaining} more ${remaining === 1 ? "question" : "questions"}.`);
          return room > 0 ? [...prev, ...additions.slice(0, room)] : prev;
        }
        return [...prev, ...additions];
      }
      const removeSet = new Set(targetIds);
      return prev.filter(item => !removeSet.has(item));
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

  const pickerOptions = useMemo<Choice<PickerRootTab>[]>(() => PICKER_TAB_SPECS.map(spec => ({
    value: spec.value,
    hint: spec.label,
    label: (
      <>
        <HugeiconsIcon icon={spec.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
        <span className={cn("grid transition-[grid-template-columns,margin-left] duration-200 ease-out motion-reduce:transition-none",
          rootTab === spec.value ? "ml-1.5 grid-cols-[1fr]" : "grid-cols-[0fr]")}>
          <span className="overflow-hidden">{spec.label}</span>
        </span>
      </>
    ),
  })), [rootTab]);

  const showingFolders = !activeCollectionId && !browse.query && rootTab !== "all";
  const previewMismatch = previewing && detail.data && checkDetail ? checkDetail(detail.data.payload) : previewing && fit ? fit(previewing) : null;
  const previewSelected = previewing ? selectedSet.has(previewing.id) : false;
  const backLabel = current ? current.name : browse.query ? "search results" : "questions";

  return (
    <>
      {/* Single, calm toolbar: either Preview header, Folder breadcrumb + search, or Segmented + search */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b px-6 py-3">
        {previewing ? (
          <>
            <Button type="button" size="sm" variant="ghost" className="-ms-2 max-w-[65%]" onClick={() => setPreviewing(undefined)}>
              <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
              <span dir="auto" className="truncate">Back to {backLabel}</span>
            </Button>
            {!previewMismatch && (
              <Button type="button" size="sm" variant={previewSelected ? "secondary" : "outline"}
                onClick={() => toggleSelect(previewing.id, !previewSelected)}>
                {previewSelected && <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.5} />}
                {previewSelected ? "Selected" : "Select question"}
              </Button>
            )}
          </>
        ) : (
          <>
            {activeCollectionId ? (
              <div className="min-w-0 flex-1">
                <ModalFolderBreadcrumb
                  collectionId={activeCollectionId}
                  collections={list}
                  onSelect={target => {
                    if (target.kind === "root") switchRootTab(target.tab ?? rootTab);
                    else {
                      const found = list.find(c => c.id === target.id);
                      if (found) openCollection(found);
                    }
                  }}
                />
              </div>
            ) : (
              <Segmented
                label="Browse question bank"
                value={rootTab}
                options={pickerOptions}
                hideSelectedHint
                onChange={next => switchRootTab(next)}
                className="h-9"
              />
            )}
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div className="min-w-0 flex-1 sm:w-64"><BankSearch browse={browse} id="qb-picker-search" /></div>
              {activeCollectionId && browse.query && (
                <Button type="button" variant="ghost" size="sm" className="shrink-0 text-muted-foreground"
                  onClick={() => switchRootTab("all", { keepSearch: true })}>
                  Search all
                </Button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Single clean scroll body */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
        {previewing ? (
          <div className="mx-auto max-w-2xl">
            {previewMismatch && (
              <p role="status" className="mb-4 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-sm text-muted-foreground">
                {previewMismatch}
              </p>
            )}
            <QueryContent query={detail} label="question" isEmpty={() => false} emptyTitle="">
              {data => <QuestionPreview detail={data} collections={list} academySlug={scope.academySlug} />}
            </QueryContent>
          </div>
        ) : showingFolders ? (
          <FolderGroupGrid
            key={rootTab}
            group={rootTab}
            collections={list}
            pending={collections.isPending && !collections.data}
            surface="border"
            showFilter={false}
            onOpenCollection={openCollection}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {current?.kind === "source_document" && childSections.length > 0 && !browse.query && (
              <DocumentSectionsStrip
                documentName={current.name}
                sections={childSections}
                surface="border"
                onOpenSection={openCollection}
              />
            )}
            <QuestionList
              browse={browse}
              selected={selectedSet}
              onSelect={toggleSelect}
              onOpen={(row, shiftKey) => {
                const mismatch = fit ? fit(row) : null;
                if (mismatch) setPreviewing(row);
                else toggleSelect(row.id, !selectedSet.has(row.id), shiftKey);
              }}
              onPreview={setPreviewing}
              fit={fit}
              collections={list}
              groupBy="none"
              surface="border"
              onBroadenSearch={activeCollectionId && browse.query ? () => switchRootTab("all", { keepSearch: true }) : undefined}
            />
          </div>
        )}
      </div>

      {/* Fixed footer */}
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
