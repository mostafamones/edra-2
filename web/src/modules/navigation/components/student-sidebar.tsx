import { useCallback } from "react";
import { useCanonicalHref, usePortalPath } from "../use-routing";

import Link from "@/components/shared/link";
import { useSearchParams } from "@/lib/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { Mortarboard01Icon } from "@hugeicons/core-free-icons";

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

import { Badge } from "@/components/ui/badge";
import { STUDENT_GROUPS } from "../manifest";
import { STUDENT_SIDEBAR_ICONS } from "../sidebar-icons";
import { PortalFooter } from "./portal-footer";

/** Academies the student is connected to, for Search. */
export type StudentSidebarAcademy = { name: string; slug: string; participationType?: string | null };

/** One flat list on desktop and in the phone menu; a selected academy filter carries across destinations. */
export function StudentSidebar({ academies = [] }: { academies?: StudentSidebarAcademy[] }) {
  const href = useCanonicalHref();
  const studentPath = usePortalPath("student");
  const academy = useSearchParams().get("academy");
  const { setOpenMobile } = useSidebar();
  const closeMobile = useCallback(() => setOpenMobile(false), [setOpenMobile]);
  const isActive = (item: string) => studentPath === item || (item !== "/learn" && studentPath.startsWith(`${item}/`));
  const filtered = (item: string) => academy && academies.some((entry) => entry.slug === academy) ? `${href(item)}?${new URLSearchParams({ academy })}` : href(item);
  return (
    <Sidebar collapsible="icon" variant="inset" className="group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]">
      <SidebarHeader>
        <SidebarMenu className="-mx-2 w-auto min-h-12 justify-center">
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild className="font-heading transition-[width,height,padding,margin] group-data-[collapsible=icon]:ms-2">
              <Link href={filtered("/learn")} onClick={closeMobile}>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <HugeiconsIcon icon={Mortarboard01Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                </span>
                <span className="truncate text-base font-medium">Edra Learning</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        {studentPath !== "/learn" && <div className="mt-2 flex group-data-[collapsible=icon]:hidden">
          <SearchMenu platform="student" academies={academies} />
        </div>}
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {STUDENT_GROUPS.map((group) => (
          <SidebarGroup key={group.label} className="py-0.5">
            <SidebarGroupLabel className="text-sidebar-foreground/80 dark:text-sidebar-foreground/70">{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.href}>
                    {item.soon ? (
                      <>
                        <SidebarMenuButton tooltip={`${item.label} · Soon`} disabled aria-disabled="true" className="text-sidebar-foreground/90 dark:text-sidebar-foreground/75">
                          <HugeiconsIcon icon={STUDENT_SIDEBAR_ICONS[item.href]} strokeWidth={1.5} aria-hidden="true" />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                        <SidebarMenuBadge><Badge variant="secondary" className="h-4 px-1.5 text-[10px]">Soon</Badge></SidebarMenuBadge>
                      </>
                    ) : (
                      <SidebarMenuButton asChild tooltip={item.label} className="text-sidebar-foreground/90 dark:text-sidebar-foreground/75" isActive={isActive(item.href)}>
                        <Link href={filtered(item.href)} onClick={closeMobile} aria-current={isActive(item.href) ? "page" : undefined}>
                          <HugeiconsIcon icon={STUDENT_SIDEBAR_ICONS[item.href]} strokeWidth={1.5} aria-hidden="true" />
                          <span>{item.label}</span>
                        </Link>
                      </SidebarMenuButton>
                    )}
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter><PortalFooter portal="student" /></SidebarFooter>
    </Sidebar>
  );
}
