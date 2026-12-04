import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { AiMagicIcon, BookOpen01Icon, File01Icon, FileUploadIcon } from "@hugeicons/core-free-icons";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { BankCollection } from "./bank-contract";
import { maxBatchPages, nextPageRange, type PageRange } from "./import-limits";

export const newDocument = "new";

function formatMb(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function quickRanges(totalPages: number): PageRange[] {
  if (totalPages <= maxBatchPages) return [];
  const ranges: PageRange[] = [];
  for (let start = 1; start <= totalPages && ranges.length < 4; start += maxBatchPages) {
    ranges.push(nextPageRange(start, totalPages));
  }
  return ranges;
}

/** Source PDF dropzone, document destination, page-range picker, and extraction triggers. */
export function ImportSetup({
  standalone,
  bookFiles,
  fileIndex,
  bookFile,
  inspected,
  totalPages,
  range,
  largeBook,
  partialRange,
  readyToImport,
  libraryDocuments,
  choice,
  existingDocument,
  status,
  unsaved,
  geminiAcademyId,
  onSelectFiles,
  onChooseBook,
  onDocumentChoice,
  onKeyFile,
  onRangeChange,
  onSample,
  onExtractLocal,
  onExtractGemini,
  headerAction,
}: {
  standalone: boolean;
  bookFiles: File[];
  fileIndex: number;
  bookFile?: File;
  inspected?: { file: File; pages: number } | { file: File; error: string };
  totalPages: number;
  range: PageRange;
  largeBook: boolean;
  partialRange: boolean;
  readyToImport: boolean;
  libraryDocuments: BankCollection[];
  choice?: { file: File; existing: string; name: string };
  existingDocument?: BankCollection;
  status: string;
  unsaved: boolean;
  geminiAcademyId?: string;
  onSelectFiles: (files: File[]) => void;
  onChooseBook: (index: number) => void;
  onDocumentChoice: (next: { file: File; existing: string; name: string }) => void;
  onKeyFile: (file?: File) => void;
  onRangeChange: (range: PageRange) => void;
  onSample: () => void;
  onExtractLocal: () => void;
  onExtractGemini: () => void;
  headerAction?: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const presets = quickRanges(totalPages);
  const canExtract = readyToImport && !!choice?.name.trim() && !status;

  function dropPdfs(fileList: FileList | null) {
    const pdfs = Array.from(fileList ?? []).filter(file => file.type === "application/pdf" || /\.pdf$/iu.test(file.name));
    if (pdfs.length) onSelectFiles(pdfs);
  }

  return (
    <form
      className={cn("overflow-hidden rounded-xl bg-muted/35 dark:bg-card", standalone && "mx-auto w-full max-w-3xl")}
      onSubmit={event => {
        event.preventDefault();
        if (readyToImport && !status) onExtractLocal();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <HugeiconsIcon icon={BookOpen01Icon} strokeWidth={1.5} className="size-4.5 text-muted-foreground" />
          <span className="font-heading text-sm font-semibold">{standalone ? "Import PDF" : "New import"}</span>
          {standalone && <Badge variant="secondary">Beta</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" disabled={!!status} onClick={onSample}>Try sample</Button>
          {headerAction}
        </div>
      </div>

      <div className="space-y-5 p-5">
        <div
          onDragOver={event => { event.preventDefault(); if (!status) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            if (!status) dropPdfs(event.dataTransfer.files);
          }}
          className={cn(
            "rounded-xl border border-dashed border-border/80 bg-background/70 p-4 transition-colors dark:bg-muted/30",
            dragging && "border-primary bg-primary/[0.04]",
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <HugeiconsIcon icon={bookFile ? File01Icon : FileUploadIcon} strokeWidth={1.5} className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <Field>
                  <FieldLabel htmlFor="qb-book" className="text-sm font-medium">Question PDFs</FieldLabel>
                  <Input
                    id="qb-book"
                    type="file"
                    multiple
                    accept=".pdf,application/pdf"
                    disabled={!!status}
                    className="h-auto cursor-pointer border-0 bg-transparent p-0 text-xs text-muted-foreground shadow-none file:me-3 file:cursor-pointer file:rounded-md file:border file:border-input file:bg-background file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-foreground hover:file:bg-muted focus-visible:ring-0"
                    onChange={event => {
                      const files = Array.from(event.target.files ?? []);
                      onSelectFiles(files);
                    }}
                  />
                </Field>
              </div>
            </div>
            {bookFile && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                <Badge variant="secondary" className="font-normal">{formatMb(bookFile.size)}</Badge>
                {totalPages > 0 && <Badge variant="outline" className="font-normal">{totalPages} pages</Badge>}
              </div>
            )}
          </div>
        </div>

        {bookFile && (
          <div className="grid gap-4 sm:grid-cols-2">
            {bookFiles.length > 1 && (
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="qb-file">PDF to import</FieldLabel>
                <Select value={String(fileIndex)} disabled={!!status} onValueChange={value => onChooseBook(Number(value))}>
                  <SelectTrigger id="qb-file" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{bookFiles.map((file, index) => <SelectItem key={index} value={String(index)}>{index + 1}. {file.name}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            )}

            {choice && (
              <Field>
                <FieldLabel htmlFor="qb-document">Source document</FieldLabel>
                <Select value={existingDocument ? choice.existing : newDocument} disabled={!!status || !libraryDocuments.length}
                  onValueChange={existing => onDocumentChoice({ ...choice, existing })}>
                  <SelectTrigger id="qb-document" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={newDocument}>New document</SelectItem>
                    {libraryDocuments.map(item => <SelectItem key={item.id} value={item.id}><span dir="auto">{item.name}</span></SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}

            {choice && !existingDocument && (
              <Field>
                <FieldLabel htmlFor="qb-document-name">Document name</FieldLabel>
                <Input id="qb-document-name" dir="auto" maxLength={255} value={choice.name} disabled={!!status} aria-invalid={!choice.name.trim() || undefined}
                  onChange={event => onDocumentChoice({ ...choice, name: event.target.value })} />
              </Field>
            )}

            {!largeBook && (!totalPages || !partialRange) && (
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="qb-key">Answer key (optional PDF)</FieldLabel>
                <Input key={`${fileIndex}:${bookFile.name}:${bookFile.lastModified}`} id="qb-key" type="file" accept=".pdf,application/pdf" disabled={!!status}
                  onChange={event => onKeyFile(event.target.files?.[0])} />
              </Field>
            )}
          </div>
        )}

        {bookFile && !inspected && <p role="status" className="text-sm text-muted-foreground">Opening PDF…</p>}
        {inspected && "error" in inspected && <Alert variant="destructive"><AlertTitle>{inspected.error}</AlertTitle></Alert>}

        {totalPages > 0 && (
          <fieldset className="space-y-2.5 rounded-lg bg-background/70 p-3.5 dark:bg-muted/30" disabled={!!status}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="text-sm font-medium">Page range · {totalPages} pages</legend>
              {presets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {presets.map(preset => {
                    const active = range.first === preset.first && range.last === preset.last;
                    return (
                      <Button key={preset.first} type="button" size="xs" variant={active ? "secondary" : "ghost"} className="tabular-nums"
                        onClick={() => onRangeChange(preset)}>
                        {preset.first}–{preset.last}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Field className="w-28">
                <FieldLabel htmlFor="qb-first">First page</FieldLabel>
                <Input id="qb-first" type="number" min={1} max={totalPages} value={range.first || ""} onChange={event => onRangeChange(nextPageRange(Number(event.target.value), totalPages))} />
              </Field>
              <Field className="w-28">
                <FieldLabel htmlFor="qb-last">Last page</FieldLabel>
                <Input id="qb-last" type="number" min={range.first || 1} max={Math.min(totalPages, range.first + maxBatchPages - 1)} value={range.last || ""}
                  onChange={event => onRangeChange({ ...range, last: Number(event.target.value) })} />
              </Field>
              {!readyToImport && <p role="status" className="text-sm text-destructive">Choose up to {maxBatchPages} consecutive pages.</p>}
            </div>
          </fieldset>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 bg-muted/40 px-5 py-3.5 dark:bg-muted/30">
        <span className="text-xs text-muted-foreground tabular-nums">
          {readyToImport ? `Pages ${range.first}–${range.last} · ${range.last - range.first + 1} ${range.last === range.first ? "page" : "pages"}` : "Select a PDF to begin"}
        </span>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant={geminiAcademyId ? "outline" : "default"} disabled={!canExtract}>
            <HugeiconsIcon icon={FileUploadIcon} strokeWidth={1.5} />{geminiAcademyId ? "Extract locally" : "Extract questions"}
          </Button>
          {geminiAcademyId && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" disabled={!canExtract}><HugeiconsIcon icon={AiMagicIcon} strokeWidth={1.5} />Extract with Gemini</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Send pages to Gemini?</AlertDialogTitle>
                  <AlertDialogDescription>Google receives the text or images of pages {range.first}–{range.last} from {bookFile?.name}. The separate answer key stays in Edra. Use test material approved for sharing.{unsaved && " A new review replaces your unsaved questions."}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={onExtractGemini}>Extract with Gemini</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>
    </form>
  );
}
