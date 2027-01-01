
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname } from "@/lib/navigation";

type Parent = { label: string; href: string };
export type BreadcrumbSegment = { label: string; href?: string; onClick?: () => void };

// Titles of list items the student or staff member just opened, by public path, so the breadcrumb
// names the item while its page loads. Written only on click, so never on the server.
const crumbs = new Map<string, string>();
export function rememberCrumb(href: string, title: string) {
  crumbs.set(new URL(href, window.location.href).pathname, title);
}
const Context = createContext<{
  title: string | null;
  parent: Parent | null;
  trail: BreadcrumbSegment[] | null;
  publish: (title: string, path: string, parent?: Parent, loading?: boolean) => () => void;
  publishTrail: (trail: BreadcrumbSegment[] | null, path: string) => () => void;
}>({
  title: null,
  parent: null,
  trail: null,
  publish: () => () => {},
  publishTrail: () => () => {},
});

export function BreadcrumbTitleProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [entry, setEntry] = useState<{ title: string; path: string; parent?: Parent; loading?: boolean } | null>(null);
  const [trailEntry, setTrailEntry] = useState<{ trail: BreadcrumbSegment[] | null; path: string } | null>(null);
  const publish = useCallback((title: string, path: string, parent?: Parent, loading?: boolean) => {
    const next = { title, path, parent, loading };
    setEntry(next);
    return () => setEntry((current) => current === next ? null : current);
  }, []);
  const publishTrail = useCallback((trail: BreadcrumbSegment[] | null, path: string) => {
    if (!trail) {
      setTrailEntry((current) => (current === null ? null : null));
      return () => {};
    }
    const next = { trail, path };
    setTrailEntry(next);
    return () => setTrailEntry((current) => current === next ? null : current);
  }, []);
  const current = entry?.path === path ? entry : null;
  const title = current && !current.loading ? current.title : crumbs.get(path) ?? current?.title ?? null;
  const parent = entry?.path === path ? entry.parent ?? null : null;
  const trail = trailEntry?.path === path ? trailEntry.trail : null;
  const value = useMemo(() => ({ title, parent, trail, publish, publishTrail }), [title, parent, trail, publish, publishTrail]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useBreadcrumbOverride = () => useContext(Context).title;
export const useBreadcrumbParent = () => useContext(Context).parent;
export const useBreadcrumbTrailValue = () => useContext(Context).trail;

/** `loading` marks `title` as a generic placeholder that a remembered list title replaces. */
export function useBreadcrumbTitle(title: string, parent?: Parent, loading = false) {
  const { publish } = useContext(Context);
  const path = usePathname();
  useEffect(() => publish(title, path, parent?.href && parent?.label ? { href: parent.href, label: parent.label } : undefined, loading), [title, path, publish, parent?.href, parent?.label, loading]);
}

/** Publishes a multi-segment interactive breadcrumb trail in the site header for the active route. */
export function useBreadcrumbTrail(trail: BreadcrumbSegment[] | null) {
  const { publishTrail } = useContext(Context);
  const path = usePathname();
  useEffect(() => publishTrail(trail, path), [trail, path, publishTrail]);
}

export function BreadcrumbTitle({ title }: { title: string }) {
  useBreadcrumbTitle(title);
  return null;
}
