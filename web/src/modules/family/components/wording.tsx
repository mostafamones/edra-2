import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, RefreshIcon } from "@hugeicons/core-free-icons";
import { WhatsappOutlineIcon } from "@/components/shared/brands/outline";

import { useBreadcrumbTitle } from "@/components/shared/breadcrumb-title";
import { HeaderActions } from "@/components/shared/header-actions";
import { Segmented } from "@/components/shared/segmented";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isAcademyManager, type AcademyEntry } from "@/modules/academies";
import { AcademyGate } from "@/modules/auth";

import { chooseParentTemplate, chooseParentWording, fetchAccountTemplates, updateParentSender } from "../actions";
import { KIND_LABELS, libraryOption, TEMPLATE_LIBRARY, TEMPLATE_SETS, wordingName, type MessageLanguage, type TemplateSet } from "../library";
import { parentReportKeys } from "../queries";
import type { AccountTemplateOption, MessageSettings } from "../sender.server";
import { templateValues, type MessageContent, type MessageKind } from "../templates";
import { messageSettingsOptions, useSettingsChange } from "./change";
import { WordingSheet, type WordingItem } from "./sheet";
import { MessagesSummary } from "./summary";
import { TemplateBody } from "./template-body";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const PROBLEM: Record<string, string> = {
  missing: "Template removed", not_approved: "Not approved", parameters: "Placeholders don’t match",
  extra_parameters: "Needs extra parameters", category: "Wrong category", paused: "Paused", disabled: "Disabled", rejected: "Rejected",
  deleted: "Deleted", pending_deletion: "Being deleted",
};
const LANGUAGES = [{ value: "en" as const, label: "English" }, { value: "ar" as const, label: "العربية" }];
const STATUS_TONE = {
  ok: "border-emerald-500/30 text-emerald-700 dark:text-emerald-400", warn: "border-amber-500/30 text-amber-700 dark:text-amber-400", bad: "border-red-500/30 text-red-700 dark:text-red-400",
} as const;
const PREVIEW_DATE = "2027-01-09T15:00:00Z";
const dirOf = (language: MessageLanguage): "rtl" | "ltr" => (language === "ar" ? "rtl" : "ltr");
const languageOf = (code: string | null | undefined, fallback: MessageLanguage): MessageLanguage => code ? (code.startsWith("ar") ? "ar" : "en") : fallback;

function sample(kind: MessageKind, academy: string, language: MessageLanguage): Record<string, string> {
  const ar = language === "ar";
  const content: MessageContent = {
    academy, student: ar ? "سارة أحمد" : "Sara Ahmed", title: ar ? "الفيزياء - الوحدة 3" : "Physics, Unit 3", date: PREVIEW_DATE,
    status: "present", lessons: ar ? ["قوانين نيوتن", "الشغل والطاقة"] : ["Newton's laws", "Work and energy"],
    type: "exam", score: 18, maxScore: 20, previousScore: 16,
  };
  return templateValues(kind, content, language);
}

/** Meta template names an option sends: the wording and, for Present and Late, its check-in version. */
function libraryNames(kind: MessageKind, option: number): string[] {
  const wording = libraryOption(kind, option);
  return wording.arrived ? [wording.name, wording.arrived.name] : [wording.name];
}

/** `/app/<slug>/messages`: every parent message and its template. Managers view; Owners and Head Admins choose. */
export function ParentMessagesPage() {
  return <AcademyGate>{academy => <Content key={academy.id} academy={academy} />}</AcademyGate>;
}

function Content({ academy }: { academy: AcademyEntry }) {
  useBreadcrumbTitle("Parent updates");
  const manager = isAcademyManager(academy.role);
  const settings = useQuery({ ...messageSettingsOptions(academy.id), enabled: manager });
  return (
    <main className="page-shell min-w-0 gap-6">
      <h1 className="sr-only">Parent updates</h1>
      {!manager ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><HugeiconsIcon icon={WhatsappOutlineIcon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>Only academy managers can view parent messages</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : settings.isPending ? (
        <PageSkeleton />
      ) : settings.isError ? (
        <Alert variant="destructive">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
          <AlertTitle>Couldn’t load parent messages</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span className="min-w-0 break-words">{settings.error.message}</span>
            <Button variant="outline" size="sm" disabled={settings.isFetching} onClick={() => void settings.refetch()}>Try again</Button>
          </AlertDescription>
        </Alert>
      ) : <Messages academy={academy} settings={settings.data} />}
    </main>
  );
}

type Row = {
  kind: MessageKind; set: TemplateSet;
  /** The template text with {{n}} placeholders, or null when none is chosen. */
  body: string | null; language: MessageLanguage;
  template: string; badge?: string; problem?: string;
};

function Messages({ academy, settings }: { academy: AcademyEntry; settings: MessageSettings }) {
  const change = useSettingsChange(academy.id);
  const [editing, setEditing] = useState<{ set: TemplateSet; kind: MessageKind } | null>(null);
  const own = settings.provider === "own" && settings.account !== null;
  const useLibrary = !own || settings.account!.directSend;
  const templates = useQuery({
    queryKey: parentReportKeys.templates(academy.id),
    queryFn: async () => { const result = await fetchAccountTemplates(academy.id); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: !useLibrary,
    staleTime: 60_000,
  });
  const { language, library, provider } = settings;
  // Approval status matters only when Edra's sender sends the wording as templates.
  const pending = (kind: MessageKind, option: number, previewLanguage: MessageLanguage) =>
    provider === "edra" && library !== null && libraryNames(kind, option).some(name => library[`${name}:${previewLanguage}`] !== "APPROVED");

  const row = (set: TemplateSet, kind: MessageKind): Row => {
    const choice = settings.choices[kind];
    if (useLibrary) {
      const option = libraryOption(kind, choice.edraOption);
      return { kind, set, body: option[language], language, template: wordingName(option.option), badge: pending(kind, option.option, language) ? "Awaiting approval" : undefined };
    }
    const chosen = templates.data?.find(entry => entry.name === choice.ownName && entry.language === choice.ownLanguage);
    const problem = !choice.ownName ? "No template" : choice.ownStatus === "problem" ? PROBLEM[choice.ownProblem ?? "missing"] ?? "Needs attention" : undefined;
    return { kind, set, body: chosen?.body ?? null, language: languageOf(choice.ownLanguage, language), template: choice.ownName ?? "—", badge: choice.ownLanguage ?? undefined, problem };
  };

  const open = (set: TemplateSet, kind: MessageKind) => setEditing({ set, kind });
  const close = () => setEditing(null);
  const status = (entry: Row): { label: string; tone: "ok" | "warn" | "bad" } | null => {
    if (!useLibrary) return entry.problem ? { label: entry.problem, tone: "bad" } : templates.isPending ? null : { label: "Approved", tone: "ok" };
    if (entry.badge) return { label: entry.badge, tone: "warn" };
    return provider === "edra" && library !== null ? { label: "Approved", tone: "ok" } : null;
  };
  const rows = TEMPLATE_SETS.flatMap(set => set.kinds.map(kind => row(set, kind))).map(entry => ({ ...entry, state: status(entry) }));
  // Without anything to report (Edra's approvals unknown), the Status column is left out.
  const statuses = rows.some(entry => entry.state);

  return (
    <>
      <HeaderActions>
        <div className="flex items-center gap-2">
          {!useLibrary && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="outline" size="icon" aria-label="Refresh templates" disabled={templates.isFetching} onClick={() => void templates.refetch()}>
                  <HugeiconsIcon icon={RefreshIcon} strokeWidth={1.5} className={templates.isFetching ? "animate-spin" : undefined} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Refresh templates</TooltipContent>
            </Tooltip>
          )}
          <Segmented label="Message language" value={language} options={LANGUAGES} disabled={!settings.canEdit || change.isPending}
            onChange={next => change.mutate(() => updateParentSender(academy.id, { language: next }))} />
        </div>
      </HeaderActions>
      <MessagesSummary academyId={academy.id} settings={settings} />
      {!useLibrary && templates.isError && (
        <Alert variant="destructive">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
          <AlertTitle>Couldn’t load the account’s templates</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span className="min-w-0 break-words">{templates.error.message}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void templates.refetch()}>Try again</Button>
          </AlertDescription>
        </Alert>
      )}
      <Table className="w-full">
        <TableHeader>
          <TableRow className="*:px-4 hover:bg-transparent">
            <TableHead>Message</TableHead>
            <TableHead className="max-md:hidden">Set</TableHead>
            <TableHead>{useLibrary ? "Wording" : "Template"}</TableHead>
            <TableHead className="w-full max-lg:hidden">Preview</TableHead>
            {statuses && <TableHead>Status</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(entry => {
            const state = entry.state;
            return (
              <TableRow key={entry.kind} className="cursor-pointer *:px-4 *:py-3.5" onClick={() => open(entry.set, entry.kind)}>
                <TableCell className="font-medium">
                  <button type="button" className="rounded-sm text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    aria-label={`${KIND_LABELS[entry.kind]}: ${settings.canEdit ? "change" : "view"} ${useLibrary ? "wording" : "template"}`}
                    onClick={event => { event.stopPropagation(); open(entry.set, entry.kind); }}>
                    {KIND_LABELS[entry.kind]}
                  </button>
                </TableCell>
                <TableCell className="text-muted-foreground max-md:hidden">{entry.set.label}</TableCell>
                <TableCell className="max-w-48 truncate">{!useLibrary && templates.isPending ? <Skeleton className="h-4 w-20" /> : entry.template}</TableCell>
                <TableCell className="max-w-0 max-lg:hidden">
                  {!useLibrary && templates.isPending ? <Skeleton className="h-4 w-3/4" />
                    : entry.body ? <TemplateBody body={entry.body} parameters={sample(entry.kind, academy.name, entry.language)} dir={dirOf(entry.language)} className="overflow-hidden text-ellipsis whitespace-nowrap text-muted-foreground" />
                    : <span className="text-muted-foreground">No template</span>}
                </TableCell>
                {statuses && <TableCell>{state && <Badge variant="outline" className={STATUS_TONE[state.tone]}>{state.label}</Badge>}</TableCell>}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {editing && useLibrary && (
        <LibraryDialog set={editing.set} academyName={academy.name} settings={settings} pending={pending} saving={change.isPending}
          onClose={close} onSave={option => change.mutate(() => chooseParentWording(academy.id, editing.set.id, option), { onSuccess: close })} />
      )}
      {editing && !useLibrary && (
        <AccountDialog kind={editing.kind} academyName={academy.name} settings={settings} templates={templates.data ?? []} saving={change.isPending}
          onClose={close} onSave={value => change.mutate(() => chooseParentTemplate(academy.id, editing.kind, { own: value }), { onSuccess: close })} />
      )}
    </>
  );
}

const SKELETON_ROWS = [{ label: "w-16", set: "w-20", preview: "w-11/12" }, { label: "w-10", set: "w-20", preview: "w-4/5" }, { label: "w-14", set: "w-20", preview: "w-5/6" },
  { label: "w-32", set: "w-20", preview: "w-11/12" }, { label: "w-12", set: "w-14", preview: "w-10/12" }, { label: "w-28", set: "w-14", preview: "w-9/12" }, { label: "w-16", set: "w-16", preview: "w-11/12" }];

/** The page while settings load: the facts card and the message table with their real proportions. */
function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading parent messages" className="flex w-full flex-col gap-6">
      <Card className="w-full flex-row items-center gap-6 px-5 py-5 max-md:flex-col max-md:items-stretch">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
          {["w-24", "w-8", "w-8", "w-8"].map((width, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="size-10 shrink-0 rounded-lg" />
              <div className="flex flex-col">
                <Skeleton className="my-0.5 h-3 w-12" />
                <Skeleton className={`my-1 h-4 ${width}`} />
              </div>
            </div>
          ))}
        </div>
        <Skeleton className="h-8 w-20 rounded-lg" />
      </Card>
      <Table className="w-full">
        <TableHeader>
          <TableRow className="*:px-4 hover:bg-transparent">
            <TableHead>Message</TableHead>
            <TableHead className="max-md:hidden">Set</TableHead>
            <TableHead>Wording</TableHead>
            <TableHead className="w-full max-lg:hidden">Preview</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {SKELETON_ROWS.map((row, index) => (
            <TableRow key={index} className="*:px-4 *:py-3.5 hover:bg-transparent">
              <TableCell><Skeleton className={`my-[3px] h-4 ${row.label}`} /></TableCell>
              <TableCell className="max-md:hidden"><Skeleton className={`my-[3px] h-4 ${row.set}`} /></TableCell>
              <TableCell><Skeleton className="my-[3px] h-4 w-16" /></TableCell>
              <TableCell className="max-lg:hidden"><Skeleton className={`my-[3px] h-4 ${row.preview}`} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Edra's library for a set: choosing a wording applies it to every message in the set. */
function LibraryDialog({ set, academyName, settings, pending, saving, onClose, onSave }: {
  set: TemplateSet; academyName: string; settings: MessageSettings; saving: boolean;
  pending: (kind: MessageKind, option: number, language: MessageLanguage) => boolean;
  onClose: () => void; onSave: (option: number) => void;
}) {
  const count = Math.min(...set.kinds.map(kind => TEMPLATE_LIBRARY[kind].length));
  const items: WordingItem[] = Array.from({ length: count }, (_, index) => {
    const option = index + 1;
    return {
      value: String(option), title: wordingName(option),
      badge: set.kinds.some(kind => pending(kind, option, settings.language)) ? "Awaiting approval" : undefined,
      messages: previewLanguage => set.kinds.map(kind => ({
        label: KIND_LABELS[kind], body: libraryOption(kind, option)[previewLanguage],
        parameters: sample(kind, academyName, previewLanguage), dir: dirOf(previewLanguage),
      })),
    };
  });
  return (
    <WordingSheet open onOpenChange={next => { if (!next) onClose(); }} title={`${set.label} templates`}
      value={String(settings.choices[set.kinds[0]].edraOption)} items={items} language={settings.language} languages
      saving={saving} readOnly={!settings.canEdit} empty="No templates." onSave={value => onSave(Number(value))} />
  );
}

/** The academy's approved templates that fit one message. */
function AccountDialog({ kind, academyName, settings, templates, saving, onClose, onSave }: {
  kind: MessageKind; academyName: string; settings: MessageSettings; templates: AccountTemplateOption[]; saving: boolean;
  onClose: () => void; onSave: (value: { name: string; language: string }) => void;
}) {
  const choice = settings.choices[kind];
  const items: WordingItem[] = templates.filter(entry => entry.fits.includes(kind)).map(entry => ({
    value: `${entry.name}:${entry.language}`, title: entry.name, badge: entry.language,
    messages: () => [{ label: KIND_LABELS[kind], body: entry.body, parameters: sample(kind, academyName, languageOf(entry.language, settings.language)), dir: "auto" as const }],
  }));
  return (
    <WordingSheet open onOpenChange={next => { if (!next) onClose(); }} title={`${KIND_LABELS[kind]} template`}
      value={choice.ownName && choice.ownLanguage ? `${choice.ownName}:${choice.ownLanguage}` : ""} items={items} language={settings.language} languages={false}
      saving={saving} readOnly={!settings.canEdit} empty="No approved templates in this account fit this message."
      onSave={value => { const [name, language] = value.split(":"); onSave({ name, language }); }} />
  );
}
