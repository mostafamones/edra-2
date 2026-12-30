import { useEffect, useState } from "react";

export type SettingsTarget = { id: string; open?: boolean };

const WAIT_MS = 4000;
let pending: SettingsTarget | null = null;
const listeners = new Set<() => void>();

/**
 * Asks Settings to bring a control into view once its page shows it. Kept in memory rather than in the URL: clearing
 * a hash is a navigation, and a route with a pending view would remount and lose a panel that was just opened.
 */
export function requestSettingsTarget(target: SettingsTarget) {
  pending = target;
  listeners.forEach((listener) => listener());
}

/** The element a target names: the control itself, or the row whose label points at it. */
function find(id: string) {
  const element = document.getElementById(id);
  if (element) return { element, row: element };
  const label = document.querySelector<HTMLElement>(`label[for="${CSS.escape(id)}"]`);
  return label ? { element: label, row: label.parentElement?.parentElement ?? label } : null;
}

/** Scrolls to the requested control and focuses it, or presses it when it opens a stacked page, sheet or dialog. */
export function useSettingsTarget(pathname: string) {
  const [request, setRequest] = useState(0);
  useEffect(() => {
    const listener = () => setRequest((value) => value + 1);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  useEffect(() => {
    const requested = pending;
    if (!requested) return;
    const target: SettingsTarget = requested;
    let timer = 0;
    const started = performance.now();
    function attempt() {
      if (pending !== target) return;
      const found = find(target.id);
      if (!found) {
        if (performance.now() - started < WAIT_MS) timer = window.setTimeout(attempt, 100);
        else pending = null;
        return;
      }
      pending = null;
      found.row.scrollIntoView({ block: "center", behavior: "smooth" });
      found.row.animate(
        [{ boxShadow: "0 0 0 2px var(--ring)" }, { boxShadow: "0 0 0 2px transparent" }],
        { duration: 1600, easing: "ease-out" },
      );
      if (target.open) found.element.click();
      else if (found.element.matches("button, input, select, textarea, [tabindex]")) found.element.focus({ preventScroll: true });
    }
    attempt();
    return () => window.clearTimeout(timer);
  }, [request, pathname]);
}
