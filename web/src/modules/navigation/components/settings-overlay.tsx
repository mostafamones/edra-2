import { Fragment, useCallback, useEffect, useRef, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Search01Icon } from "@hugeicons/core-free-icons";

import Link from "@/components/shared/link";
import { BreadcrumbTitleProvider } from "@/components/shared/breadcrumb-title";
import { HeaderActionsTarget } from "@/components/shared/header-actions";
import { SettingsStackProvider, useSettingsStack } from "@/components/shared/settings-stack";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useRouter as useTanStackRouter } from "@tanstack/react-router";
import { usePathname, useRouter, useSearchParams } from "@/lib/navigation";
import { manageSection, type SettingsSection } from "@/lib/routing";
import { cn } from "@/lib/utils";
import { useAuth } from "@/modules/auth";
import { useBookingRegistrationStatus } from "@/modules/students";

import { canViewStaffItem, findStaffItem, STAFF_MANAGEMENT_NAV, type ManagementEntry } from "../manifest";
import { STAFF_SIDEBAR_ICONS } from "../sidebar-icons";
import { openSearch } from "../search/types";
import { useSettingsTarget } from "../use-settings-target";
import { useCanonicalHref } from "../use-routing";

const REGISTRATIONS = "/app/manage/bookings";

function activeFor(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The entries this member may open, grouped, and the one the current page belongs to. */
function useSettingsEntries(pathname: string) {
  const { activeAcademy } = useAuth();
  const role = activeAcademy?.role ?? null;
  const registrations = useBookingRegistrationStatus();
  const groups = STAFF_MANAGEMENT_NAV.map((group) => ({
    label: group.label,
    items: group.items.filter((entry) => {
      const item = findStaffItem(entry.href);
      return item && canViewStaffItem(item, role) && !(entry.href === REGISTRATIONS && registrations.hidden);
    }),
  })).filter((group) => group.items.length > 0);
  // The longest matching entry wins, so Profile is not also active on its Structure sub-page.
  const current = groups.flatMap((group) => group.items)
    .flatMap((entry) => [entry.href, ...(entry.also ?? [])].filter((target) => activeFor(pathname, target)).map((target) => ({ entry, length: target.length })))
    .sort((a, b) => b.length - a.length)[0]?.entry;
  return { groups, current, registrations: registrations.total };
}

function EntryLink({ entry, active, badge, className }: { entry: ManagementEntry; active: boolean; badge?: number; className?: string }) {
  const href = useCanonicalHref();
  return (
    <Link href={href(entry.href)} aria-current={active ? "page" : undefined} prefetch
      className={cn("flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-sm text-sidebar-foreground/90 outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring dark:text-sidebar-foreground/75",
        active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground dark:text-sidebar-accent-foreground", className)}>
      <HugeiconsIcon icon={STAFF_SIDEBAR_ICONS[entry.href]} size={16} strokeWidth={1.5} aria-hidden="true" />
      <span className="truncate">{entry.label}</span>
      {badge ? <span className="ml-auto text-xs tabular-nums text-sidebar-foreground/70" aria-label={`${badge} registrations`}>{badge}</span> : null}
    </Link>
  );
}

const SETTINGS_HEADER_ACTIONS_ID = "settings-header-actions";

/** The last page shown without Settings, by its history position, so closing can return to that entry. */
let background: { index: number; href: string } | null = null;
function historyIndex(state: unknown) { return (state as { __TSR_index?: number }).__TSR_index ?? 0; }

/** Remembers the page under Settings while no section is open. */
export function useRememberSettingsBackground(active: boolean) {
  const router = useTanStackRouter();
  const href = useLocationHref();
  useEffect(() => {
    if (active) background = { index: historyIndex(router.state.location.state), href };
  }, [active, href, router]);
}
function useLocationHref() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return `${pathname}${search ? `?${search}` : ""}`;
}

/**
 * Settings open over the current staff page, which stays mounted underneath: the router keeps the section in
 * `?settings=` while the address bar shows `/{slug}/manage/…`. Sections keep their own breadcrumb title and header actions, apart from the page's.
 */
export function SettingsOverlay({ section, children }: { section: SettingsSection; children: ReactNode }) {
  return (
    <BreadcrumbTitleProvider>
      <HeaderActionsTarget id={SETTINGS_HEADER_ACTIONS_ID}>
        <SettingsStackProvider><Overlay section={section}>{children}</Overlay></SettingsStackProvider>
      </HeaderActionsTarget>
    </BreadcrumbTitleProvider>
  );
}

function Overlay({ section, children }: { section: SettingsSection; children: ReactNode }) {
  const pathname = `/app/manage/${section}`;
  const router = useRouter();
  const page = usePathname();
  const search = useSearchParams();
  const panel = useRef<HTMLElement>(null);
  const { groups, current, registrations } = useSettingsEntries(pathname);
  const title = current?.label ?? findStaffItem(pathname)?.label ?? "Settings";

  const history = useTanStackRouter();
  // Like Back, closing returns to the page's own history entry, so section changes inside Settings leave no trail.
  const close = useCallback(() => {
    const rest = new URLSearchParams(search);
    rest.delete("settings");
    const query = rest.toString();
    const entry = manageSection(page);
    const href = entry ? `/${entry.slug}` : `${page}${query ? `?${query}` : ""}`;
    const index = historyIndex(history.state.location.state);
    if (background?.href === href && background.index < index) history.history.go(background.index - index);
    else router.push(href, { scroll: false });
  }, [history, router, page, search]);
  useSettingsTarget(section);
  const { entries, setHost } = useSettingsStack();
  const top = useRef<(() => void) | null>(null);
  useEffect(() => { top.current = entries.at(-1)?.close ?? null; }, [entries]);
  /** Closes every stacked page above `index`; -1 returns to the section itself. */
  const popTo = (index: number) => entries.slice(index + 1).reverse().forEach((entry) => entry.close());

  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Menus, dialogs and sheets handle their own Escape first; only an unclaimed Escape closes settings.
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      const layers = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'));
      if (layers.some((layer) => layer !== panel.current)) return;
      if (top.current) top.current();
      else close();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [close]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center md:p-10">
      <div aria-hidden="true" className="absolute inset-0 bg-black/30 duration-150 animate-in fade-in-0 supports-backdrop-filter:backdrop-blur-xs" onClick={() => close()} />
      {/* `isolate` keeps blend modes inside the panel, such as the avatar ring's, from switching off the backdrop blur. */}
      <section ref={panel} role="dialog" aria-label="Settings" tabIndex={-1} data-settings-panel=""
        className="relative isolate flex size-full overflow-hidden bg-background outline-none duration-150 animate-in fade-in-0 zoom-in-[0.98] md:h-[min(56rem,100%)] md:max-w-6xl md:rounded-xl md:shadow-lg md:ring-1 md:ring-foreground/10">
        <nav aria-label="Settings" className="hidden w-56 shrink-0 flex-col gap-4 overflow-y-auto border-r bg-sidebar p-3 text-sidebar-foreground md:flex">
          <Button type="button" variant="outline" size="sm" onClick={openSearch} className="w-full justify-start gap-2 px-2 font-normal text-muted-foreground">
            <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
            <span className="flex-1 text-start">Search settings</span>
            <Kbd className="h-4 min-w-4 bg-foreground/10 text-[10px]" aria-label="Slash">/</Kbd>
          </Button>
          {groups.map((group) => (
            <div key={group.label} className="flex flex-col gap-0.5">
              <p className="px-2 pb-1 text-xs font-medium text-sidebar-foreground/70">{group.label}</p>
              {group.items.map((entry) => (
                <EntryLink key={entry.href} entry={entry} active={entry === current} badge={entry.href === REGISTRATIONS ? registrations : undefined} />
              ))}
            </div>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            {entries.length === 0 ? <h2 className="min-w-0 truncate font-heading text-base font-semibold">{title}</h2> : (
              <Breadcrumb className="min-w-0 font-heading">
                <BreadcrumbList className="flex-nowrap overflow-hidden">
                  {[{ id: "section", title }, ...entries].map((entry, index, all) => (
                    <Fragment key={entry.id}>
                      {index > 0 && <BreadcrumbSeparator />}
                      <BreadcrumbItem className="min-w-0">
                        {index === all.length - 1
                          ? <BreadcrumbPage className="truncate font-semibold">{entry.title}</BreadcrumbPage>
                          : <BreadcrumbLink asChild><button type="button" className="cursor-pointer truncate" onClick={() => popTo(index - 1)}>{entry.title}</button></BreadcrumbLink>}
                      </BreadcrumbItem>
                    </Fragment>
                  ))}
                </BreadcrumbList>
              </Breadcrumb>
            )}
            {/* The section's actions stay mounted under a stacked page but only belong to the section itself. */}
            <div id={SETTINGS_HEADER_ACTIONS_ID} className={cn("ml-auto flex items-center gap-2", entries.length > 0 && "hidden")} />
            {entries.length > 0 && <div className="flex-1" />}
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Search settings" onClick={openSearch} className="md:hidden">
              <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" />
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Close settings" onClick={() => close()}>
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Close</TooltipContent>
            </Tooltip>
          </header>
          <nav aria-label="Settings sections" className="flex shrink-0 gap-1 overflow-x-auto border-b bg-sidebar px-3 py-2 text-sidebar-foreground md:hidden">
            {groups.flatMap((group) => group.items).map((entry) => (
              <EntryLink key={entry.href} entry={entry} active={entry === current} badge={entry.href === REGISTRATIONS ? registrations : undefined} />
            ))}
          </nav>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">{children}</div>
            {entries.length > 0 && <div ref={setHost} className="absolute inset-0" />}
          </div>
        </div>
      </section>
    </div>
  );
}
