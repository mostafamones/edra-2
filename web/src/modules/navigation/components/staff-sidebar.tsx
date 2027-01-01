import { memo, useCallback, type ReactNode } from "react";
import { usePortalPath, useCanonicalHref } from "../use-routing";

import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";

import { Badge } from "@/components/ui/badge";
import { SearchMenu } from "../search/menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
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
  ASSESSMENT_PATHS,
  type NavItem,
  type StaffRole,
} from "../manifest";
import { STAFF_SIDEBAR_ICONS, type SidebarIcon } from "../sidebar-icons";
import { AcademySwitcher } from "./academy-switcher";
import { QuickCreate } from "./quick-create";
import { PortalFooter } from "./portal-footer";
import { LiveSessionCard } from "@/modules/sessions";
import { UploadCard } from "@/modules/content";
import { useStaffAnnouncementUnread } from "@/modules/announcements";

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

/**
 * Rail labels hidden in the collapsed sidebar. They vanish at once on collapse and fade back once the expanding rail is nearly
 * wide, instead of showing squeezed. A transition rather than a mount animation, so page changes don't replay it.
 */
const LATE_FADE = "transition-[opacity,visibility] delay-150 duration-150 group-data-[collapsible=icon]:invisible group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:delay-0 group-data-[collapsible=icon]:duration-75 motion-reduce:transition-none";

const WorkspaceNavigation = memo(function WorkspaceNavigation({ pathname, role, closeMobile }: {
  pathname: string;
  role: StaffRole | null;
  closeMobile: () => void;
}) {
  const questionBank = pageFor("/app/question-bank");
  const unread = useStaffAnnouncementUnread();
  const link = (path: string, props: Partial<Parameters<typeof StaffLink>[0]> = {}) => <StaffLink item={pageFor(path)} pathname={pathname} closeMobile={closeMobile} {...props} />;
  return (
    <>
      <SidebarGroup className="pb-0.5">
        <SidebarGroupContent>
          <SidebarMenu>
            {link("/app")}
            {link("/app/calendar")}
            <WorkspaceGroup label="Classes">
              {link("/app/schedules", { also: ["/app/attendance"] })}
              {link("/app/students")}
            </WorkspaceGroup>
            <WorkspaceGroup label="Learning">
              {link("/app/content")}
              {link("/app/assessments", { also: ASSESSMENT_PATHS })}
              {canViewStaffItem(questionBank, role) && link("/app/question-bank", { badge: <SidebarMenuBadge className={`${LATE_FADE} group-data-[collapsible=icon]:flex`}><Badge variant="secondary" className="h-4 px-1.5 text-[10px]">BETA</Badge></SidebarMenuBadge> })}
            </WorkspaceGroup>
            <WorkspaceGroup label="Communication">
              {link("/app/announcements", { badge: unread > 0 ? <SidebarMenuBadge className={`${LATE_FADE} group-data-[collapsible=icon]:flex`} aria-label={`${unread} unread announcements`}>{unread}</SidebarMenuBadge> : undefined })}
            </WorkspaceGroup>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
});

function WorkspaceGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <SidebarMenuItem className="h-6 overflow-hidden px-2 pt-2 transition-[height] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-[collapsible=icon]:h-2 motion-reduce:transition-none">
        {/* The label fades across the whole collapse; its text waits on expand so it never shows squeezed. Collapsed, the row
            shrinks to a small gap between the icon groups, with the rail's timing. */}
        <span className={`block truncate text-xs font-medium text-sidebar-foreground/80 ${LATE_FADE}`}>{label}</span>
      </SidebarMenuItem>
      {children}
    </>
  );
}

export function StaffSidebar() {
  const pathname = usePortalPath("staff");
  const { activeAcademy } = useAuth();
  const { setOpenMobile } = useSidebar();
  const role = activeAcademy?.role ?? null;
  const closeMobile = useCallback(() => setOpenMobile(false), [setOpenMobile]);

  return (
    <Sidebar collapsible="icon" variant="inset" className="group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]">
      <SidebarHeader>
        <AcademySwitcher />
        {/* Collapsed, Search leaves the flow (rather than display: none) so its fade can run as a transition. */}
        <div className="mt-2 flex items-center justify-end gap-1 group-data-[collapsible=icon]:flex-col">
          {pathname !== "/app" && <SearchMenu platform="staff" className={`${LATE_FADE} group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:w-0 group-data-[collapsible=icon]:overflow-hidden`} />}
          <QuickCreate labeled={pathname === "/app"} />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <WorkspaceNavigation pathname={pathname} role={role} closeMobile={closeMobile} />
      </SidebarContent>
      <SidebarFooter>
        {activeAcademy && <UploadCard academyId={activeAcademy.id} />}
        {activeAcademy && <LiveSessionCard academyId={activeAcademy.id} />}
        <PortalFooter />
      </SidebarFooter>
    </Sidebar>
  );
}
