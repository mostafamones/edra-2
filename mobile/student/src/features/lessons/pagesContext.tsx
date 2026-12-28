import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import type { LessonDetailsService } from "../../api/studentLessons.ts";
import type { AccountScope } from "../../core/scope.ts";
import type { LessonActions } from "./actions.ts";
import { UnitMemory } from "./unitPage.ts";

/**
 * What the unit and lesson pages read besides their typed props: the detail service, the later flows'
 * typed actions (all optional; unbound actions hide their controls) and the tab's in-memory unit places.
 * Provided once per Lessons tab, which is per account. Kept out of the destination props so the destination
 * components stay stable module-level types.
 */
export type LessonPagesValue = Readonly<{
  service: LessonDetailsService;
  actions: LessonActions;
  memory: UnitMemory;
}>;

const LessonPagesContext = createContext<LessonPagesValue | null>(null);

export function LessonPagesProvider({
  service,
  actions,
  scope,
  children,
}: {
  service: LessonDetailsService;
  actions?: LessonActions | null;
  scope: AccountScope;
  children: ReactNode;
}) {
  // One memory per account: a different scope starts empty.
  const [memory, setMemory] = useState(() => ({ scope, memory: new UnitMemory(scope) }));
  let current = memory;
  if (memory.scope !== scope) {
    current = { scope, memory: new UnitMemory(scope) };
    setMemory(current);
  }
  const value = useMemo<LessonPagesValue>(() => ({ service, actions: actions ?? {}, memory: current.memory }), [service, actions, current.memory]);
  return <LessonPagesContext.Provider value={value}>{children}</LessonPagesContext.Provider>;
}

export function useLessonPages(): LessonPagesValue {
  const value = useContext(LessonPagesContext);
  if (!value) throw new Error("LessonPagesProvider missing (LessonsTab `pages`)");
  return value;
}

export function useOptionalLessonPages(): LessonPagesValue | null {
  return useContext(LessonPagesContext);
}
