import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft01Icon, Loading03Icon, Logout01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from "@/components/ui/select";
import { ACADEMY_ROLE_LABELS } from "@/modules/academies";
import { requestSessionRecovery } from "@/modules/auth";

import { onIdentityChange } from "../client";
import { FailurePanel } from "../failures/components/panel";
import { usePreviewAction, usePreviewStatus } from "../use-preview";
import { studentShortcuts } from "../student-shortcuts";

const HIDDEN_KEY = "edra:developer-preview-hidden";

export function DeveloperPreviewFrame({ children }: { children: ReactNode }) {
  const status = usePreviewStatus();
  const { pending, run } = usePreviewAction();
  const bar = useRef<HTMLDivElement>(null);
  const preview = status.data?.available && status.data.active ? status.data : null;
  const active = Boolean(preview);
  // Remembered across reloads. The bar only renders after the browser-only status query, so reading storage here never mismatches the server render.
  const [hidden, setHiddenState] = useState(() => { try { return typeof window !== "undefined" && localStorage.getItem(HIDDEN_KEY) === "1"; } catch { return false; } });
  const setHidden = (update: boolean | ((value: boolean) => boolean)) => setHiddenState((value) => {
    const next = typeof update === "function" ? update(value) : update;
    try { if (next) localStorage.setItem(HIDDEN_KEY, "1"); else localStorage.removeItem(HIDDEN_KEY); } catch { /* Best effort. */ }
    return next;
  });

  useEffect(() => {
    if (!active) return;
    const toggle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === ".") {
        event.preventDefault();
        setHidden((value) => !value);
      }
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [active]);

  useEffect(() => onIdentityChange(() => window.location.reload()), []);
  useEffect(() => {
    if (!preview || preview.current.kind === "original") return;
    const remaining = new Date(preview.expiresAt).getTime() - Date.now();
    if (!Number.isFinite(remaining)) return;
    const timer = setTimeout(() => requestSessionRecovery("preview"), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [preview]);

  useEffect(() => {
    const element = bar.current;
    if (!active || !element) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty("--edra-preview-bar", `${element.offsetHeight}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--edra-preview-bar");
    };
  }, [active]);

  return (
    <>
      {preview && (
        <>
          <div ref={bar} role="region" aria-label="Developer preview" className={`${hidden ? "hidden" : "grid"} sticky top-1 z-50 mx-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-t-xl border-b bg-background px-3 min-h-12 py-1 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]`}>
            <Select value={preview.run.id} disabled={pending} onOpenChange={(open) => { if (open) void status.refetch(); }}
              onValueChange={(value) => {
                if (value !== preview.run.id) void run("switch", { runId: preview.run.id, targetRunId: value,
                  logicalId: "account:staff:owner", expectedRevision: preview.revision, returnTo: null });
              }}>
              <SelectTrigger size="sm" aria-label="Preview academy" className="w-auto max-w-full justify-self-start"><SelectValue /></SelectTrigger>
              <SelectContent>{(preview.academies ?? [preview.run]).map(academy =>
                <SelectItem key={academy.id} value={academy.id}>{academy.academySlug}</SelectItem>)}</SelectContent>
            </Select>
            <div className="flex min-w-0 items-center justify-center gap-2">
              <Select
                value={preview.current.logicalId ?? "original"}
                disabled={pending}
                onOpenChange={(open) => { if (open) void status.refetch(); }}
                onValueChange={(value) => {
                  if (value === "original" || value === preview.current.logicalId) return;
                  void run("switch", {
                    runId: preview.run.id, logicalId: value, expectedRevision: preview.revision, returnTo: window.location.href,
                  });
                }}
              >
                <SelectTrigger size="sm" aria-label="Preview identity" className="w-auto max-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {preview.current.kind === "original" && <SelectItem value="original" disabled>{preview.current.displayName}</SelectItem>}
                  <SelectGroup><SelectLabel>Staff</SelectLabel>
                  {preview.staffTargets.map((target) => (
                    <SelectItem key={target.logicalId} value={target.logicalId}>
                      {`${target.displayName} · ${ACADEMY_ROLE_LABELS[target.role]}`}
                    </SelectItem>
                  ))}
                  </SelectGroup>
                  <SelectGroup><SelectLabel>Students</SelectLabel>{studentShortcuts(preview.students,preview.current.logicalId).map(student=><SelectItem key={student.logicalId} value={student.logicalId}>{student.displayName} · {student.participationType === "online_only" ? "Online student" : "Student"}</SelectItem>)}</SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1">
              {pending && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} className="size-4 animate-spin" aria-label="Switching" />}
              <FailurePanel />
              {preview.current.kind === "student" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => void run("return", { runId: preview.run.id, expectedRevision: preview.revision })}
                >
                  <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />Return to staff
                </Button>
              )}
              <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:hover:bg-destructive/20" disabled={pending} onClick={() => void run("exit", { runId: preview.run.id })}>
                <HugeiconsIcon icon={Logout01Icon} strokeWidth={1.5} />Exit preview
              </Button>
            </div>
          </div>
          {hidden && <button type="button" aria-label="Show developer preview" onClick={() => setHidden(false)} className="fixed inset-x-0 top-0 z-50 h-2 cursor-pointer" />}
          <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 rounded-md border-2 border-primary" />
          <style>{`[data-slot=sidebar-container]{top:var(--edra-preview-bar,0px);height:calc(100svh - var(--edra-preview-bar,0px))}[data-slot=sidebar-wrapper]{height:calc(100svh - var(--edra-preview-bar,0px));min-height:0}`}</style>
        </>
      )}
      {!pending && children}
    </>
  );
}
