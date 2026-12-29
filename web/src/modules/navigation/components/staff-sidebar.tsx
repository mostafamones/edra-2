import type { ReactNode } from "react";
import { usePortalPath, useCanonicalHref } from "../use-routing";

import Link from "@/components/shared/link";
import { useRouter } from "@/lib/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchMenu } from "../search/menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/modules/auth";

import {
  canViewStaffItem,
  findStaffItem,
  NAV_ICONS,
  STAFF_MANAGEMENT_NAV,
  ASSESSMENT_PATHS,
  type ManagementEntry,
  type NavItem,
  type StaffRole,
} from "../manifest";
import { STAFF_SIDEBAR_ICONS, type SidebarIcon } from "../sidebar-icons";
import { AcademySwitcher } from "./academy-switcher";
import { QuickCreate } from "./quick-create";
import { PortalFooter } from "./portal-footer";
import { useBookingRegistrationStatus } from "@/modules/students/sidebar";
import { LiveSessionCard } from "@/modules/sessions/sidebar";
import { UploadCard } from "@/modules/content/sidebar";
import { useStaffAnnouncementUnread } from "@/modules/announcements/shell";
import { useManagementReturn } from "../use-management-return";

function pageFor(href: string): NavItem {
  const item = findStaffItem(href);
  if (!item) throw new Error(`Missing staff navigation page: ${href}`);
  return item;
}

function activeFor(pathname: string, href: string) {
  return pathname === href || (href !== "/app" && href !== "/app/manage" && pathname.startsWith(`${href}/`));
}

function StaffLink({ item, icon = STAFF_SIDEBAR_ICONS[item.href], pathname, closeMobile, also = [], badge }: {
  item: NavItem;
  icon?: SidebarIcon;
  pathname: string;
  closeMobile: () => void;
  /** Other pages that keep this entry active. */
  also?: readonly string[];
  badge?: ReactNode;
}) {
  const href = useCanonicalHref();
  const Icon = NAV_ICONS[item.icon];
  const active = [item.href, ...also].some((target) => activeFor(pathname, target));
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={item.label} isActive={active} className={icon ? "text-sidebar-foreground/90 dark:text-sidebar-foreground/75" : undefined}>
        <Link href={href(item.href)} onClick={closeMobile} aria-current={pathname === item.href ? "page" : undefined}>
          {icon ? <HugeiconsIcon icon={icon} strokeWidth={1.5} aria-hidden="true" /> : <Icon aria-hidden="true" />}
          <span>{item.label}</span>
        </Link>
      </SidebarMenuButton>
      {badge}
    </SidebarMenuItem>
  );
}

function WorkspaceNavigation({ pathname, role, closeMobile }: {
  pathname: string;
  role: StaffRole | null;
  closeMobile: () => void;
}) {
  const questionBank = pageFor("/app/question-bank");
  const unread = useStaffAnnouncementUnread();
  return (
    <>
      <SidebarGroup>
        <SidebarGroupContent className="flex flex-col gap-2">
          <SidebarMenu>
            <StaffLink item={pageFor("/app")} pathname={pathname} closeMobile={closeMobile} />
            <StaffLink item={pageFor("/app/calendar")} pathname={pathname} closeMobile={closeMobile} />
            <StaffLink item={pageFor("/app/students")} pathname={pathname} closeMobile={closeMobile} />
            <StaffLink item={pageFor("/app/schedules")} pathname={pathname} closeMobile={closeMobile} also={["/app/attendance"]} />
            <StaffLink item={pageFor("/app/content")} pathname={pathname} closeMobile={closeMobile} />
            <StaffLink item={pageFor("/app/assessments")} pathname={pathname} closeMobile={closeMobile} also={ASSESSMENT_PATHS} />
            {canViewStaffItem(questionBank, role) && <StaffLink item={questionBank} pathname={pathname} closeMobile={closeMobile} badge={<SidebarMenuBadge><Badge variant="secondary" className="h-4 px-1.5 text-[10px]">BETA</Badge></SidebarMenuBadge>} />}
            <StaffLink item={pageFor("/app/announcements")} pathname={pathname} closeMobile={closeMobile}
              badge={unread > 0 ? <SidebarMenuBadge aria-label={`${unread} unread announcements`}>{unread}</SidebarMenuBadge> : undefined} />
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
}

/** An entry matches by its own label or by the pages it covers, so "Structure" finds General. */
function matchesQuery(entry: ManagementEntry, query: string) {
  const labels = [entry.label, ...(entry.also ?? []).map((href) => findStaffItem(href)?.label ?? "")];
  return labels.some((label) => label.toLowerCase().includes(query));
}

const REGISTRATIONS = "/app/manage/bookings";

function ManagementNavigation({ pathname, role, closeMobile, query }: { pathname: string; role: StaffRole | null; closeMobile: () => void; query: string }) {
  const href = useCanonicalHref();
  const registrations = useBookingRegistrationStatus();
  const needle = query.trim().toLowerCase();
  // The longest matching entry wins, so Profile is not also active on its Structure sub-page.
  const current = STAFF_MANAGEMENT_NAV.flatMap((group) => group.items).flatMap((entry) => [entry.href, ...(entry.also ?? [])].filter((target) => activeFor(pathname, target)).map((target) => ({ entry: entry.href, length: target.length }))).sort((a, b) => b.length - a.length)[0]?.entry;
  const visible = STAFF_MANAGEMENT_NAV.flatMap((group) => group.items).filter((entry) => canViewStaffItem(pageFor(entry.href), role) && matchesQuery(entry, needle)
    && !(entry.href === REGISTRATIONS && registrations.hidden));
  if (needle && visible.length === 0) return <p role="status" className="px-3 py-6 text-center text-sm text-sidebar-foreground/90 dark:text-sidebar-foreground/75 group-data-[collapsible=icon]:hidden">No results</p>;
  return (
    <>
      {STAFF_MANAGEMENT_NAV.map((group) => {
        const entries = group.items.filter((entry) => visible.includes(entry));
        if (!entries.length) return null;
        return (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel className="text-sidebar-foreground/80 dark:text-sidebar-foreground/70">{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {entries.map((entry) => {
                  const active = entry.href === current;
                  const isRegistrations = entry.href === REGISTRATIONS;
                  const icon = <HugeiconsIcon icon={STAFF_SIDEBAR_ICONS[entry.href]} strokeWidth={1.5} aria-hidden="true" />;
                  return (
                    <SidebarMenuItem key={entry.href}>
                      <SidebarMenuButton asChild tooltip={entry.label} isActive={active} className="text-sidebar-foreground/90 dark:text-sidebar-foreground/75">
                        <Link href={href(entry.href)} onClick={closeMobile} aria-current={active ? "page" : undefined}>
                          {icon}
                          <span>{entry.label}</span>
                        </Link>
                      </SidebarMenuButton>
                      {isRegistrations && registrations.total > 0 && <SidebarMenuBadge aria-label={`${registrations.total} registrations`}>{registrations.total}</SidebarMenuBadge>}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        );
      })}
    </>
  );
}

/** Management footer: sits where the workspace footer's Manage button is, so the two read as replacing each other. */
function BackFooter({ closeMobile, returnTo }: { closeMobile: () => void; returnTo: () => string }) {
  const router = useRouter();
  return (
    <div className="flex rounded-lg py-1 group-data-[collapsible=icon]:justify-center">
      <Button variant="ghost" className="h-9 w-full justify-start gap-1 px-2 text-sidebar-foreground/90 dark:text-sidebar-foreground/75 group-data-[collapsible=icon]:size-9 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0" aria-label="Back" onClick={() => { closeMobile(); router.push(returnTo()); }}>
        <HugeiconsIcon icon={ArrowLeft02Icon} size={20} strokeWidth={1.5} aria-hidden="true" />
        <span className="group-data-[collapsible=icon]:hidden">Back</span>
      </Button>
    </div>
  );
}

export function StaffSidebar() {
  const pathname = usePortalPath("staff");
  const { activeAcademy } = useAuth();
  const { setOpenMobile } = useSidebar();
  const role = activeAcademy?.role ?? null;
  const management = pathname === "/app/manage" || pathname.startsWith("/app/manage/");
  const returnTo = useManagementReturn(activeAcademy?.slug, pathname, management);
  const closeMobile = () => setOpenMobile(false);

  return (
    <Sidebar collapsible="icon" variant="inset" className="group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]">
      <SidebarHeader>
        <AcademySwitcher />
        {management && <div className="mt-2 flex group-data-[collapsible=icon]:hidden"><SearchMenu platform="staff" /></div>}
        {!management && (
          <div className="mt-2 flex items-center justify-end gap-1 group-data-[collapsible=icon]:flex-col">
            {pathname !== "/app" && <SearchMenu platform="staff" className="group-data-[collapsible=icon]:hidden" />}
            <QuickCreate labeled={pathname === "/app"} />
          </div>
        )}
      </SidebarHeader>
      <SidebarContent>
        {management ? (
          <ManagementNavigation pathname={pathname} role={role} closeMobile={closeMobile} query="" />
        ) : (
          <WorkspaceNavigation pathname={pathname} role={role} closeMobile={closeMobile} />
        )}
      </SidebarContent>
      <SidebarFooter>
        {activeAcademy && <UploadCard academyId={activeAcademy.id} />}
        {management ? <BackFooter closeMobile={closeMobile} returnTo={returnTo} /> : <>{activeAcademy && <LiveSessionCard academyId={activeAcademy.id} />}<PortalFooter /></>}
      </SidebarFooter>
    </Sidebar>
  );
}
