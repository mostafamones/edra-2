import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

const EASE = [0.32, 0.72, 0, 1] as const;

/**
 * One dock per page: the slot owns the shell that grows and shrinks; panels portal their content into it.
 * Only one panel owns the dock. Opening another closes the current one, and its content replaces the old in place.
 */
type Owner = { id: string; close: () => void };
let target: HTMLElement | null = null;
let owner: Owner | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const getTarget = () => target;
const isOpen = () => owner !== null;

function claim(next: Owner) {
  const previous = owner;
  owner = next;
  emit();
  // The previous panel closes in the background; the shell stays open because it now has a new owner.
  if (previous && previous.id !== next.id) previous.close();
}

function release(id: string) {
  if (owner?.id !== id) return;
  owner = null;
  emit();
}

function setTarget(element: HTMLElement | null) {
  if (target === element) return;
  target = element;
  emit();
}

function useTransition() {
  const reduced = useReducedMotion();
  return reduced ? { duration: 0 } : { duration: 0.32, ease: EASE };
}

/** Where a page's side panel docks: place it after the page's main, inside a flex row. */
export function SidePanelSlot() {
  const open = useSyncExternalStore(subscribe, isOpen, () => false);
  const mobile = useIsMobile();
  const transition = useTransition();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div key="side-panel"
          // `overflow-clip` (not hidden) keeps the panel's sticky body working while the width animates.
          className="shrink-0 overflow-clip border-l bg-background md:flex md:justify-end max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:top-(--header-height,4rem) max-md:z-30"
          initial={mobile ? { x: "100%" } : { width: 0 }}
          animate={mobile ? { x: 0 } : { width: "auto" }}
          exit={mobile ? { x: "100%" } : { width: 0 }}
          transition={transition}>
          <div ref={setTarget} className="relative h-full shrink-0 md:w-[28rem] xl:w-[32rem]" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * A titled panel docked beside the page, shifting the page instead of covering it. Full screen on phones.
 * Opening grows the dock so the page eases aside; switching panels cross-fades the content without closing the dock.
 */
export function SidePanel({ open, title, onClose, className, children }: { open: boolean; title: string; onClose: () => void; className?: string; children: ReactNode }) {
  const id = useId();
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return;
    claim({ id, close: () => close.current() });
    return () => release(id);
  }, [open, id]);
  const host = useSyncExternalStore(subscribe, getTarget, () => null);
  const transition = useTransition();
  if (!host) return null;
  return createPortal(
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside key={id} aria-label={title}
          className={cn("absolute inset-0 bg-background", className)}
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0 }}
          transition={transition}>
          <div className="sticky top-(--header-height,4rem) flex h-[calc(100svh-var(--header-height,4rem))] flex-col gap-(--page-section-gap) overflow-y-auto px-6 py-(--page-padding-y)">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{title}</h2>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Close ${title}`} onClick={onClose}>
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </div>
            {children}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>,
    host,
  );
}
