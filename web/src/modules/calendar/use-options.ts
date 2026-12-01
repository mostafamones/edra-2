import { useCallback, useMemo, useSyncExternalStore } from "react";

const CHANGE = "edra:calendar-options";
const fallback = new Map<string, string>();
const defaults = { view: "month", hour24: false, level: "all", track: "all", group: "all", hidden: [] as string[] };
type Options = typeof defaults;

function parse(raw: string | null): Options {
  try {
    const value = JSON.parse(raw ?? "null");
    if (!value || typeof value !== "object") return defaults;
    return {
      view: ["month", "week", "agenda"].includes(value.view) ? value.view : "month",
      hour24: value.hour24 === true,
      level: typeof value.level === "string" ? value.level : "all",
      track: typeof value.track === "string" ? value.track : "all",
      group: typeof value.group === "string" ? value.group : "all",
      // A saved "quiz" choice predates the consolidation of quizzes into exams.
      hidden: Array.isArray(value.hidden) ? [...new Set(value.hidden.map((kind: unknown) => kind === "quiz" ? "exam" : kind).filter((kind: unknown) => ["session", "assignment", "exam"].includes(kind as string)))] as string[] : [],
    };
  } catch { return defaults; }
}

/** Browser preferences only; server and hydration keep the default calendar. */
export function useCalendarOptions(userId: string | undefined, academyId: string) {
  const key = userId ? `edra:calendar-options:v1:${userId}:${academyId}` : null;
  const read = useCallback(() => {
    if (!key) return null;
    try { return window.localStorage.getItem(key); }
    catch { return fallback.get(key) ?? null; }
  }, [key]);
  const subscribe = useCallback((notify: () => void) => {
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) notify(); };
    const change = (event: Event) => { if ((event as CustomEvent).detail === key) notify(); };
    window.addEventListener("storage", storage);
    window.addEventListener(CHANGE, change);
    return () => { window.removeEventListener("storage", storage); window.removeEventListener(CHANGE, change); };
  }, [key]);
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const options = useMemo(() => parse(raw), [raw]);
  const update = useCallback((change: (current: Options) => Options) => {
    if (!key) return;
    const next = JSON.stringify(change(parse(read())));
    fallback.set(key, next);
    try { window.localStorage.setItem(key, next); } catch { /* Keep this visit's choice when storage is blocked. */ }
    window.dispatchEvent(new CustomEvent(CHANGE, { detail: key }));
  }, [key, read]);
  return { options, update };
}
