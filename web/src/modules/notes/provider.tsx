import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/modules/auth";
import { NoteContext } from "./trigger";
import type { NoteTarget } from "./model";

const NoteComposer = lazy(() => import("./composer").then(m => ({ default: m.NoteComposer })));

export function NoteProvider({ children, academyId }: { children: ReactNode; academyId: string }) {
  const { user } = useAuth();
  const [target, setTarget] = useState<NoteTarget | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  function open(next: NoteTarget) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTarget(next);
  }
  function close() {
    setTarget(null);
    const previous = opener.current;
    requestAnimationFrame(() => { if (previous?.isConnected) previous.focus({ preventScroll: true }); });
  }
  return <NoteContext.Provider value={user ? open : null}>
    {children}
    {user && target && <Suspense fallback={null}><NoteComposer academyId={academyId} userId={user.id} target={target} close={close} /></Suspense>}
  </NoteContext.Provider>;
}
