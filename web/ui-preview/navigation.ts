import { useMemo, useSyncExternalStore } from "react";

/** Fixture navigation: History API pushes the real list components can follow without mounting the application router. */
const subscribe = (change: () => void) => { addEventListener("popstate", change); return () => removeEventListener("popstate", change); };
const go = (href: string, replace = false) => { history[replace ? "replaceState" : "pushState"](null, "", href); dispatchEvent(new PopStateEvent("popstate")); };
const router = { push: (href: string) => go(href), replace: (href: string) => go(href, true), refresh: () => {}, back: () => history.back(), forward: () => history.forward(), prefetch: () => {} };

export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, () => location.pathname);
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash);
export function useSearchParams() { const search = useSyncExternalStore(subscribe, () => location.search); return useMemo(() => new URLSearchParams(search), [search]); }
export function redirect(href: string): never { throw new Error(`Preview redirect to ${href}`); }
export function notFound(): never { throw new Error("Preview not found"); }
