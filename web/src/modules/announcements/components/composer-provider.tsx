import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useAuth } from "@/modules/auth";

import { fetchStaffContext } from "../actions";
import { ANNOUNCEMENT_ERRORS } from "../errors";
import { announcementKeys } from "../queries";
import type { StaffContext } from "../validation";
import type { ComposerPrefill } from "./composer";
import { prefillFor, type ComposeTarget } from "./prefill";

const loadComposer = () => import("./composer");
const AnnouncementComposer = lazy(() => loadComposer().then(m => ({ default: m.AnnouncementComposer })));

type Opener = { open: (target?: ComposeTarget) => void; opening: boolean };
const ComposerContext = createContext<Opener | null>(null);

/**
 * Lets any staff page open the announcement composer in place (from a class, a session or nowhere in particular), without
 * leaving the current page. Mounted once in the academy layout; the composer is the same one the Announcements page uses.
 */
export function AnnouncementComposerProvider({ children }: { children: ReactNode }) {
  const { user, activeAcademy } = useAuth();
  const client = useQueryClient();
  const [open, setOpen] = useState<{ key: number; context: StaffContext; prefill: ComposerPrefill | null } | null>(null);
  const [opening, setOpening] = useState(false);
  const request = useRef(0);
  const userId = user?.id ?? "";

  const start = useCallback(async (target?: ComposeTarget) => {
    if (!activeAcademy || !userId) return;
    const key = ++request.current;
    setOpening(true);
    try {
      void loadComposer();
      const [context, prefill] = await Promise.all([
        client.fetchQuery({
          queryKey: announcementKeys.context(userId, activeAcademy.id),
          queryFn: async () => { const result = await fetchStaffContext({ academyId: activeAcademy.id }); if (!result.ok) throw new Error(result.message); return result.data; },
          staleTime: 60_000,
        }),
        target ? prefillFor(activeAcademy.id, target).catch(() => null) : Promise.resolve(null),
      ]);
      // A newer request, or an academy switch, supersedes this one.
      if (key !== request.current) return;
      if (!context.canPublish) { toast.error(ANNOUNCEMENT_ERRORS.no_scope); return; }
      setOpen({ key, context, prefill });
    } catch (error) {
      if (key === request.current) toast.error(error instanceof Error ? error.message : ANNOUNCEMENT_ERRORS.unavailable);
    } finally {
      if (key === request.current) setOpening(false);
    }
  }, [activeAcademy, userId, client]);

  const value = useMemo(() => ({ open: (target?: ComposeTarget) => void start(target), opening }), [start, opening]);
  return (
    <ComposerContext.Provider value={value}>
      {children}
      {open && activeAcademy && (
        <Suspense fallback={null}>
          <AnnouncementComposer key={open.key} academy={activeAcademy} userId={userId} context={open.context} prefill={open.prefill}
            onClose={() => setOpen(null)}
            onSaved={() => { setOpen(null); void client.invalidateQueries({ queryKey: announcementKeys.root(userId, activeAcademy.id) }); }} />
        </Suspense>
      )}
    </ComposerContext.Provider>
  );
}

/** Opens the composer in place; null outside the staff academy layout. */
export function useAnnouncementComposer() {
  return useContext(ComposerContext);
}
