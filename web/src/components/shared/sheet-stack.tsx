import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useBlocker } from "@tanstack/react-router";
import { usePathname, useRouter } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** An entity's compact sheet, opened over whatever is showing. Tabs are each entity sheet's own names. */
export type SheetRequest =
  | { kind: "student"; recordId: string; tab?: string }
  | { kind: "lesson"; lessonId: string; tab?: string }
  | { kind: "assessment"; type: "assignment" | "exam"; id: string; tab?: string; partId?: string; focus?: import("@/modules/assignments").MarkFocus }
  | { kind: "session"; sessionId: string };

export type SheetLayer = SheetRequest & { key: number; opener: HTMLElement | null };

/** Resolves true once the sheet may be left: its work is saved, discarded on confirmation, or there was none. */
export type SheetGuard = () => boolean | Promise<boolean>;
type Stack = {
  open: (request: SheetRequest, trigger?: HTMLElement) => void;
  guard: (guard: RefObject<SheetGuard | null>) => () => void;
  leave: (href: string, close: () => void) => void;
};

const StackContext = createContext<Stack | null>(null);
let nextKey = 0;

/**
 * Holds the stack of entity sheets for one portal and academy. Each layer opens over the last; the layers beneath stay
 * mounted, so closing one returns to the previous sheet's tab, scroll, input and focus. Navigating clears the stack, so a
 * route change first asks every sheet with unsaved work (`useSheetGuard`), top first. Key it by academy so a scope change
 * drops sheets, and their guards, from the previous academy.
 */
export function SheetStackProvider({ render, children }: { render: (layer: SheetLayer, close: () => void) => ReactNode; children: ReactNode }) {
  const [layers, setLayers] = useState<SheetLayer[]>([]);
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  useEffect(() => { pathnameRef.current = pathname; }, [pathname]);
  const [path, setPath] = useState(pathname);
  if (path !== pathname) { setPath(pathname); setLayers([]); }
  const router = useRouter();
  const guards = useRef(new Set<RefObject<SheetGuard | null>>());
  const [guarded, setGuarded] = useState(0);
  const allow = useCallback(async () => {
    for (const guard of [...guards.current].reverse()) if (!(await (guard.current?.() ?? true))) return false;
    return true;
  }, []);
  const shouldBlockFn = useCallback(async ({ current, next }: { current: { pathname: string }; next: { pathname: string } }) => current.pathname !== next.pathname && !(await allow()), [allow]);
  // Sheets keep their own beforeunload prompts; clean sheets register nothing, so this stays off for them.
  useBlocker({ disabled: guarded === 0, enableBeforeUnload: false, shouldBlockFn });
  const open = useCallback((request: SheetRequest, trigger?: HTMLElement) => {
    const opener = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setLayers(current => [...current, { ...request, key: nextKey++, opener }]);
  }, []);
  const stack = useMemo<Stack>(() => ({
    open,
    guard: (guard) => {
      guards.current.add(guard); setGuarded(count => count + 1);
      return () => { guards.current.delete(guard); setGuarded(count => count - 1); };
    },
    // The same page doesn't change the path, so the sheets are left here once their guards allow it.
    leave: (href, close) => {
      if (new URL(href, window.location.href).pathname !== pathnameRef.current) { router.push(href); return; }
      void allow().then(ok => { if (ok) { close(); setLayers([]); } });
    },
  }), [allow, open, router]);
  return (
    <StackContext.Provider value={stack}>
      {children}
      {layers.map(layer => <Fragment key={layer.key}>{render(layer, () => setLayers(current => current.filter(item => item.key !== layer.key)))}</Fragment>)}
    </StackContext.Provider>
  );
}

/** Asks `guard` before a navigation that would drop this sheet. Pass null while there is nothing unsaved. No-op outside a sheet stack. */
export function useSheetGuard(guard: SheetGuard | null) {
  const stack = useContext(StackContext);
  const latest = useRef(guard);
  useEffect(() => { latest.current = guard; });
  const active = guard !== null;
  useEffect(() => stack && active ? stack.guard(latest) : undefined, [stack, active]);
}

/**
 * Leaves the sheets for an entity's full page through every sheet's guard; `close` closes the calling sheet when the
 * page is already showing. Null outside a sheet stack.
 */
export function useLeaveSheets() {
  return useContext(StackContext)?.leave ?? null;
}

/** Opens an entity sheet over the current one, or null where this portal has none (references then stay plain links). */
export function useOpenSheet() {
  return useContext(StackContext)?.open ?? null;
}

/**
 * For a link to an entity's page: a plain click opens its sheet over the current one instead, while modified and
 * middle clicks keep following the link. Without a sheet stack the link behaves normally.
 */
export function useSheetLink() {
  const open = useOpenSheet();
  return (request: SheetRequest) => open ? (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(request, event.currentTarget);
  } : undefined;
}

/** A name that opens its entity's sheet where a sheet stack exists, and stays plain text elsewhere. */
export function SheetName({ request, className, children }: { request: SheetRequest; className?: string; children: ReactNode }) {
  const open = useOpenSheet();
  if (!open) return <span dir="auto" className={className}>{children}</span>;
  return <button type="button" dir="auto" className={cn("rounded text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", className)} onClick={event => open(request, event.currentTarget)}>{children}</button>;
}
