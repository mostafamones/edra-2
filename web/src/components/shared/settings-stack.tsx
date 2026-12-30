import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

type Entry = { id: string; title: string; close: () => void };
type Stack = { entries: Entry[]; host: HTMLElement | null; setHost: (element: HTMLElement | null) => void; push: (entry: Entry) => void; remove: (id: string) => void };

const Context = createContext<Stack | null>(null);

/** Holds the pages stacked over a settings section; the settings header turns them into breadcrumbs. */
export function SettingsStackProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const push = useCallback((entry: Entry) => setEntries((current) => [...current.filter((item) => item.id !== entry.id), entry]), []);
  const remove = useCallback((id: string) => setEntries((current) => current.filter((item) => item.id !== id)), []);
  const value = useMemo(() => ({ entries, host, setHost, push, remove }), [entries, host, push, remove]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSettingsStack() {
  const stack = useContext(Context);
  return { entries: stack?.entries ?? [], setHost: stack?.setHost };
}

/**
 * A page pushed over the current settings section, covering it in place so its scroll and drafts survive.
 * Its title becomes the last breadcrumb; the breadcrumb before it, or Escape, closes it.
 */
export function StackedPage({ open, title, onClose, className, children }: { open: boolean; title: string; onClose: () => void; className?: string; children: ReactNode }) {
  const stack = useContext(Context);
  const id = useId();
  const close = useRef(onClose);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => { close.current = onClose; });
  const push = stack?.push;
  const remove = stack?.remove;
  useEffect(() => {
    if (!open || !push || !remove) return;
    push({ id, title, close: () => close.current() });
    return () => remove(id);
  }, [open, id, title, push, remove]);
  const host = stack?.host ?? null;
  useEffect(() => { if (open && host) page.current?.focus({ preventScroll: true }); }, [open, host]);
  if (!open || !host) return null;
  return createPortal(
    <div ref={page} role="region" aria-label={title} tabIndex={-1}
      className="absolute inset-0 overflow-y-auto overscroll-contain bg-background outline-none duration-200 animate-in fade-in-0 slide-in-from-right-4">
      <div className={cn("mx-auto flex w-full max-w-3xl flex-col gap-(--page-section-gap) px-6 py-(--page-padding-y)", className)}>{children}</div>
    </div>,
    host,
  );
}
