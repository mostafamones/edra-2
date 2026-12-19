import { useEffectEvent, useLayoutEffect, useMemo, useSyncExternalStore } from "react";

import type { AccountScope } from "../../core/scope.ts";
import { AttendanceRead, type AttendanceLoad } from "./read.ts";

export function useRead<T>(
  scope: AccountScope,
  key: string | null,
  load: AttendanceLoad<T>,
  enabled: boolean,
  refreshCount: number,
  reloadAcademies: () => void,
) {
  const read = useMemo(() => new AttendanceRead(scope, load), [scope, key, load]);
  const state = useSyncExternalStore(read.subscribe, read.snapshot);
  const recheckAcademies = useEffectEvent(reloadAcademies);
  useLayoutEffect(() => {
    const clear = () => read.clear();
    scope.signal.addEventListener("abort", clear);
    return () => scope.signal.removeEventListener("abort", clear);
  }, [scope, read]);
  useLayoutEffect(() => {
    if (enabled && key !== null) return () => read.pause();
  }, [enabled, key, read]);
  useLayoutEffect(() => {
    if (enabled && key !== null) void read.refresh(() => recheckAcademies());
  }, [enabled, key, read, refreshCount]);
  const retry = () => {
    if (enabled && key !== null) void read.refresh(reloadAcademies, true);
  };
  return { ...state, retry };
}
