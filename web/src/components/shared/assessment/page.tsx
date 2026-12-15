
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useBlocker, useRouter } from "@tanstack/react-router";

import { useBreadcrumbTrail } from "@/components/shared/breadcrumb-title";
import { useCanonicalHref } from "@/modules/navigation";
import { DiscardDialog } from "./discard";
import { useAssessmentListReturn } from "./list/return";

export type FormStatus = { dirty: boolean; saving: boolean; uncertain?: boolean; discard?: () => Promise<boolean> };

type Handlers<E> = { onSaved: (entity: E) => void; onStatusChange: (status: FormStatus) => void };

type Props<E extends { id: string; title: string }> = {
  /** "assignment" or "exam". */
  noun: string;
  /** Route segment of the module, such as "assignments". */
  route: string;
  title: string;
  entity?: E;
  children: (handlers: Handlers<E>) => ReactNode;
};

/** Full-page frame shared by every assessment form. Saving opens the workspace; leaving with unsaved edits asks first. */
export function AssessmentFormPage<E extends { id: string; title: string }>({ noun, route, title, entity, children }: Props<E>) {
  const href = useCanonicalHref();
  const router = useRouter();
  const [status, setStatus] = useState<FormStatus>({ dirty: false, saving: false });
  const blocker = useBlocker({
    withResolver: true,
    enableBeforeUnload: false,
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname && Boolean(status.dirty || status.saving || status.uncertain),
  });
  const back = useAssessmentListReturn(route);
  const recordHref = entity && href(`/app/${route}/${entity.id}`);
  const trail = useMemo(() => [
    { label: "Assessments", href: back },
    ...(recordHref ? [{ label: entity?.title || `Untitled ${noun}`, href: recordHref }] : []),
    { label: recordHref ? "Edit" : `New ${noun}` },
  ], [back, recordHref, entity?.title, noun]);
  useBreadcrumbTrail(trail);
  const onStatusChange = useCallback((next: FormStatus) => {
    setStatus((before) => before.dirty === next.dirty && before.saving === next.saving && before.uncertain === next.uncertain ? before : next);
  }, []);

  return (
    <main className="page-shell">
      <h1 className="sr-only">{title}</h1>
      {children({
        onSaved: (result) => { void router.navigate({ href: href(`/app/${route}/${result.id}`), ignoreBlocker: true }); },
        onStatusChange,
      })}
      <DiscardDialog noun={noun} open={blocker.status === "blocked"} onOpenChange={(open) => { if (!open) blocker.reset?.(); }} saving={status.saving} uncertain={status.uncertain} onDiscard={async () => { if (await status.discard?.() !== false) blocker.proceed?.(); }} />
    </main>
  );
}
