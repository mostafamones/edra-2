import { createContext, Fragment, useCallback, useContext, useState, type MouseEvent, type ReactNode } from "react";
import { usePathname } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** An entity's compact sheet, opened over whatever is showing. Tabs are each entity sheet's own names. */
export type SheetRequest =
  | { kind: "student"; recordId: string; tab?: string }
  | { kind: "lesson"; lessonId: string; tab?: string }
  | { kind: "assessment"; type: "assignment" | "exam"; id: string; tab?: string }
  | { kind: "session"; sessionId: string };

export type SheetLayer = SheetRequest & { key: number; opener: HTMLElement | null };

const OpenSheet = createContext<((request: SheetRequest, trigger?: HTMLElement) => void) | null>(null);
let nextKey = 0;

/**
 * Holds the stack of entity sheets for one portal and academy. Each layer opens over the last; the layers beneath stay
 * mounted, so closing one returns to the previous sheet's tab, scroll, input and focus. Navigating clears the stack.
 * Key it by academy so a scope change drops sheets from the previous academy.
 */
export function SheetStackProvider({ render, children }: { render: (layer: SheetLayer, close: () => void) => ReactNode; children: ReactNode }) {
  const [layers, setLayers] = useState<SheetLayer[]>([]);
  const pathname = usePathname();
  const [path, setPath] = useState(pathname);
  if (path !== pathname) { setPath(pathname); setLayers([]); }
  const open = useCallback((request: SheetRequest, trigger?: HTMLElement) => {
    const opener = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setLayers(current => [...current, { ...request, key: nextKey++, opener }]);
  }, []);
  return (
    <OpenSheet.Provider value={open}>
      {children}
      {layers.map(layer => <Fragment key={layer.key}>{render(layer, () => setLayers(current => current.filter(item => item.key !== layer.key)))}</Fragment>)}
    </OpenSheet.Provider>
  );
}

/** Opens an entity sheet over the current one, or null where this portal has none (references then stay plain links). */
export function useOpenSheet() {
  return useContext(OpenSheet);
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
