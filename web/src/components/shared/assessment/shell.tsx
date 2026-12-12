
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FormProvider, useForm, useWatch, type FieldErrors, type FieldValues, type Resolver } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { IconAlertCircle, IconCheck, IconLoader2, IconSettings } from "@/components/shared/icons";
import { HeaderActions } from "@/components/shared/header-actions";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { newUuid } from "@/lib/uuid";
import type { AcademyEntry } from "@/modules/academies";
import { useAcademyScope } from "@/modules/auth";
import { useCanonicalHref } from "@/modules/navigation";
import { adoptStoredIds, identifyDraft } from "./authoring";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { OutlineContext } from "./outline";
import type { FormStatus } from "./page";

/** The outcome of one save, as the shell needs it. Each module maps its own result type onto this. */
export type SaveResult<E> = { ok: true; entity: E } | { ok: false; message: string; conflict?: boolean; uncertain?: boolean };

type Props<V extends FieldValues & { parts: unknown[] }, D, E extends { id: string }> = {
  /** The parent re-mounts the form when the academy changes. */
  academy: AcademyEntry;
  /** "assignment" or "exam". */
  noun: string;
  /** Route segment of the module, such as "assignments". */
  route: string;
  entity?: E;
  toValues: (entity?: E) => V;
  resolver: Resolver<V, unknown, D>;
  /** The draft of a form that is complete enough to save, otherwise null. Used by automatic saving, which stays silent. */
  parse: (values: V) => D | null;
  commit: (base: E | undefined, draft: D, createId: string) => Promise<SaveResult<E>>;
  /** Every query key of the module starts with this, so one invalidation refreshes lists and details. */
  rootKey: readonly unknown[];
  savedMessage: (entity: E, created: boolean) => string;
  /** Fields whose validation errors open the details sheet. */
  basicsFields: readonly string[];
  /** Setup saves itself unless this is true (work has started); afterwards the form is saved explicitly. */
  locked: boolean;
  notice?: ReactNode;
  /** Shown in the header of a new form only, such as the development fixture import. */
  tools?: ReactNode;
  basics: ReactNode;
  preview?: (values: V) => ReactNode;
  parts: (api: { edit: (index: number) => void }) => ReactNode;
  review: (api: { editDetails: () => void; editPart: (index: number) => void }) => ReactNode;
  partEditor: (api: { index: number }) => ReactNode;
  /** Wraps the whole form, for providers the editors share. */
  wrap?: (children: ReactNode) => ReactNode;
  onSaved: (entity: E) => void;
  onCancel: () => void;
  onStatusChange?: (status: FormStatus) => void;
};

type FormError = { title: string; message: string; conflict?: boolean };

/** One draft owner for the outline, active editor and transient panels. */
export function AssessmentFormShell<V extends FieldValues & { parts: unknown[] }, D, E extends { id: string }>(props: Props<V, D, E>) {
  const { academy, noun, route, entity, toValues, resolver, parse, commit, rootKey, savedMessage, basicsFields, locked, onSaved, onCancel, onStatusChange } = props;
  const queryClient = useQueryClient();
  const isCurrentAcademy = useAcademyScope();
  const href = useCanonicalHref();
  // One id per create action: a retried submit returns the same entity instead of a second one.
  const [createId] = useState(newUuid);
  const form = useForm<V, unknown, D>({ resolver, defaultValues: useMemo(() => identifyDraft(toValues(entity)) as never, [toValues, entity]) });
  const { formState: { isDirty, isSubmitting } } = form;
  const [panel, setPanel] = useState<"details" | "review" | null>(null);
  const [mobile, setMobile] = useState(false);
  const [selection, setSelection] = useState({ part: 0, question: 0 });
  const [rows, mountRows] = useState<HTMLDivElement | null>(null);
  const [tools, mountTools] = useState<HTMLDivElement | null>(null);
  const [formError, setFormError] = useState<FormError | null>(null);
  const [writing, setWriting] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [uncertain, setUncertain] = useState(false);
  const auto = !locked;
  const current = useRef<E | undefined>(entity);
  const mounted = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const active = useRef<Promise<boolean> | null>(null);
  const queued = useRef(false);
  const paused = useRef(false);
  const unresolved = useRef<{ base: E | undefined; draft: D; values: V } | null>(null);
  const [hasSaved, setHasSaved] = useState(Boolean(entity));
  const [saved, setSaved] = useState(() => JSON.stringify(form.getValues()));
  const acknowledged = useRef(saved);
  const values = useWatch({ control: form.control });
  const dirty = JSON.stringify(values) !== saved;
  const saving = pendingCount > 0 || isSubmitting;

  function failed(result: Extract<SaveResult<E>, { ok: false }>) {
    setFormError({ title: `Couldn’t ${current.current ? "save" : "create"} the ${noun}`, message: result.message, conflict: result.conflict });
  }

  function writeIds(next: V) {
    const write = (value: unknown, path: string) => {
      if (Array.isArray(value)) value.forEach((item, index) => write(item, `${path}.${index}`));
      else if (value && typeof value === "object") for (const [key, child] of Object.entries(value)) {
        const childPath = path ? `${path}.${key}` : key;
        if (key === "id" || key === "_draftId") {
          if (form.getValues(childPath as never) !== child) form.setValue(childPath as never, child as never, { shouldDirty: false });
        } else write(child, childPath);
      }
    };
    write(next, "");
  }

  async function persist(): Promise<boolean> {
    if (active.current) { queued.current = true; await active.current; }
    if (!mounted.current || paused.current) return false;
    const targetAcademyId = academy.id;
    const captured = identifyDraft(form.getValues());
    writeIds(captured);
    const draft = parse(captured);
    if (!unresolved.current && draft === null) return false;
    if (!unresolved.current && JSON.stringify(captured) === acknowledged.current && current.current) return true;
    const request = unresolved.current ?? { base: current.current, draft: draft as D, values: captured };
    unresolved.current = request;
    setWriting(true);
    setPendingCount(1);
    const work = (async () => {
      try {
        const result = await commit(request.base, request.draft, createId);
        if (!mounted.current || !isCurrentAcademy(targetAcademyId)) return false;
        if (!result.ok) {
          failed(result);
          if (!result.uncertain) unresolved.current = null;
          paused.current = Boolean(result.conflict);
          setUncertain(Boolean(result.uncertain));
          return false;
        }
        if (!request.base && "version" in result.entity && Number(result.entity.version) > 1) {
          unresolved.current = null; paused.current = true; setUncertain(false);
          failed({ ok: false, conflict: true, message: "This assessment changed after it was created. Your entries are kept; compare the latest version before continuing." });
          return false;
        }
        current.current = result.entity;
        setHasSaved(true);
        unresolved.current = null;
        setUncertain(false);
        setFormError(null);
        const stored = toValues(result.entity);
        const acceptedValues = adoptStoredIds(request.values, stored, request.values);
        // Only IDs are adopted into live fields. No reset/remount and no lost input focus.
        writeIds(adoptStoredIds(request.values, stored, form.getValues()));
        acknowledged.current = JSON.stringify(acceptedValues);
        setSaved(acknowledged.current);
        void queryClient.invalidateQueries({ queryKey: rootKey });
        return JSON.stringify(form.getValues()) === JSON.stringify(acceptedValues);
      } catch {
        if (mounted.current && isCurrentAcademy(targetAcademyId)) {
          setUncertain(true);
          setFormError({ title: "Save outcome unknown", message: "Retry the original save to check its outcome. Your newer entries are kept." });
        }
        return false;
      } finally {
        active.current = null;
        if (mounted.current) { setWriting(false); setPendingCount(0); }
      }
    })();
    active.current = work;
    return work;
  }

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = form.subscribe({ formState: { values: true }, callback: () => {
      clearTimeout(timer.current);
      if (!auto || paused.current || unresolved.current) { queued.current = Boolean(active.current); return; }
      queued.current = true;
      setPendingCount(1);
      timer.current = setTimeout(async () => {
        // Coalesce each later edit into a fresh snapshot after the previous acknowledgement.
        do {
          queued.current = false;
          await persist();
        } while (queued.current && !unresolved.current && !paused.current && mounted.current);
        if (!active.current && mounted.current) setPendingCount(0);
      }, 1200);
    } });
    return () => { mounted.current = false; clearTimeout(timer.current); queued.current = false; unsubscribe(); };
    // The subscription reads current form values; an entity refresh never replaces this draft owner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, academy.id]);

  async function discard(): Promise<boolean> {
    paused.current = true;
    clearTimeout(timer.current);
    queued.current = false;
    if (active.current) await active.current;
    clearTimeout(timer.current);
    queued.current = false;
    setPendingCount(0);
    // An unknown result cannot be described as discarded; the original request remains retryable.
    if (unresolved.current) { paused.current = false; return false; }
    return true;
  }

  useEffect(() => { onStatusChange?.({ dirty, saving, uncertain, discard }); });
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty || saving || uncertain) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving, uncertain]);

  async function save() {
    clearTimeout(timer.current);
    queued.current = false;
    const clean = await persist();
    if (!clean) setPanel(null);
    if (clean && current.current && isCurrentAcademy(academy.id)) {
      toast.success(savedMessage(current.current, !entity));
      onSaved(current.current);
    }
  }

  const parts = (values.parts ?? []) as { questions?: unknown[]; _draftId?: string }[];
  const activePart = Math.min(selection.part, parts.length - 1);
  function select(part: number, question = 0) {
    setMobile(false);
    setSelection({ part, question });
    setPanel(null);
  }
  function showInvalid(invalid: FieldErrors<V>) {
    const errors = (invalid as FieldErrors<{ parts: { questions: unknown[] }[] }>).parts;
    const part = Array.isArray(errors) ? errors.findIndex(Boolean) : -1;
    if ("title" in invalid) {
      setPanel(null);
      requestAnimationFrame(() => document.getElementById("assessment-title")?.focus());
    } else if (basicsFields.some((field) => field in invalid)) setPanel("details");
    else if (part >= 0) {
      const questions = errors?.[part]?.questions;
      select(part, Array.isArray(questions) ? Math.max(0, questions.findIndex(Boolean)) : 0);
    } else setPanel(null);
  }
  const formId = `${noun}-form`;
  const count = parts.reduce((sum, part) => sum + (part.questions?.length ?? 0), 0);
  const body = (
    <form id={formId} onSubmit={(event) => {
        if (panel !== "review") { event.preventDefault(); return; }
        void form.handleSubmit(save, showInvalid)(event);
      }} noValidate className="flex flex-col gap-4">
      <HeaderActions>
        <div className="flex items-center gap-1">
          {auto && <span role="status" className="mr-2 hidden items-center gap-1 text-xs text-muted-foreground xl:flex">
            {writing ? <><IconLoader2 className="size-4 animate-spin" />Saving…</> : hasSaved && !dirty && !uncertain ? <><IconCheck className="size-4" />Saved</> : dirty ? "Unsaved" : null}
          </span>}
          {!entity && props.tools}
          <Button type="button" size="sm" variant="ghost" aria-label="Details" onClick={() => setPanel("details")}><IconSettings /><span className="hidden md:inline">Details</span></Button>
          {props.preview?.(values as V)}
          <Button type="button" size="sm" onClick={() => setPanel("review")}>Review</Button>
        </div>
      </HeaderActions>
      <fieldset disabled={isSubmitting} className="flex min-w-0 flex-col gap-4">
        {props.notice}
        <div className="flex items-center gap-3">
          <Input id="assessment-title" aria-label="Title" maxLength={200} placeholder={`Untitled ${noun}`}
            className="min-w-0 flex-1 border-transparent bg-transparent px-0 text-xl font-semibold tracking-tight shadow-none md:text-2xl dark:bg-transparent"
            {...form.register("title" as never)} />
          <span className="hidden shrink-0 text-sm text-muted-foreground sm:inline">{count} {count === 1 ? "question" : "questions"}</span>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
        </div>
        {form.formState.errors.title && <p role="alert" className="text-sm text-destructive">{String(form.formState.errors.title.message ?? "Enter a title.")}</p>}
        <OutlineContext.Provider value={{ mobile, setMobile, active: activePart, question: selection.question, select, rows, mountRows, tools, mountTools }}>
          <div className="grid items-start gap-3 lg:grid-cols-[17rem_minmax(0,1fr)]">
            {props.parts({ edit: select })}
            {activePart >= 0 && <div key={`${activePart}-${parts[activePart]._draftId ?? ""}`} className="min-w-0">
              {props.partEditor({ index: activePart })}
            </div>}
          </div>
        </OutlineContext.Provider>
        <Sheet open={panel !== null} onOpenChange={(open) => { if (!open) setPanel(null); }}>
          <SheetContent aria-describedby={undefined} className="w-full gap-0 sm:max-w-xl">
            <SheetHeader><SheetTitle>{panel === "details" ? "Details" : "Review"}</SheetTitle></SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {panel === "details" ? props.basics : panel === "review" && props.review({ editDetails: () => setPanel("details"), editPart: select })}
            </div>
            <div className="flex justify-end gap-2 border-t p-4">
              <Button type="button" variant="ghost" onClick={() => setPanel(null)}>Back to editor</Button>
              {panel === "review" && <Button type="submit" form={formId} disabled={isSubmitting || !auto && !isDirty}>{isSubmitting ? "Saving…" : auto ? "Done" : "Save changes"}</Button>}
            </div>
          </SheetContent>
        </Sheet>
        {formError && (
          <Alert variant="destructive">
            <IconAlertCircle />
            <AlertTitle>{formError.title}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              <span>{formError.message}</span>
              {uncertain && <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void persist()}>Retry original save</Button>}
              {formError.conflict && entity && (
                <span>Your edits are still here. <a className="underline" href={href(`/app/${route}/${entity.id}`)} target="_blank" rel="noreferrer">Open the latest version</a> in a new tab to compare, then reload this page to start from it.</span>
              )}
            </AlertDescription>
          </Alert>
        )}
      </fieldset>

    </form>
  );
  return <FormProvider {...form}>{props.wrap ? props.wrap(body) : body}</FormProvider>;
}
