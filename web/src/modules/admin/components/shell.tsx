import type { CSSProperties, ReactNode } from "react";
import { createContext, useContext, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  Building03Icon,
  ChartHistogramIcon,
  Flag02Icon,
  Home01Icon,
  LockKeyholeIcon,
  Logout01Icon,
  UserSettings01Icon,
} from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { HEADER_ACTIONS_ID } from "@/components/shared/header-actions";
import { SidebarTrigger } from "@/components/shared/sidebar-trigger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePathname } from "@/lib/navigation";
import { platformOrigin } from "@/lib/routing";
import { useAuth } from "@/modules/auth";
import { adminAccessOptions, clearAdminQueryCache } from "../queries";
import type { AuthorizedAdmin } from "../types";

const AdminAccessCtx = createContext<AuthorizedAdmin | null>(null);

export function useAdminAccess(): AuthorizedAdmin {
  const ctx = useContext(AdminAccessCtx);
  if (!ctx) {
    throw new Error("useAdminAccess must be used inside AdminShell");
  }
  return ctx;
}

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: Home01Icon },
  { href: "/api-health", label: "API Health", icon: ChartHistogramIcon },
  { href: "/reports", label: "Reports", icon: Flag02Icon },
  { href: "/customers", label: "Customers", icon: Building03Icon },
  { href: "/access", label: "Access", icon: LockKeyholeIcon },
] as const;

const ROLE_LABELS = {
  developer: "Developer",
  product_manager: "Product Manager",
} as const;

function currentNavTitle(pathname: string): string {
  if (pathname === "/api-health") return "API Health";
  if (pathname === "/reports") return "Reports";
  if (pathname === "/customers") return "Customers";
  if (pathname.startsWith("/customers/")) return "Customer Record";
  if (pathname === "/access") return "Access";
  return "Overview";
}

function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/" || pathname === "/admin";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminAccessDeniedView({ reason, onSignOut }: { reason: string; onSignOut?: () => void }) {
  function goBack() {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.replace(platformOrigin("marketing"));
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 p-6">
      <Card className="w-full max-w-md space-y-4 rounded-xl p-6 shadow-none">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive">
            <HugeiconsIcon icon={AlertCircleIcon} size={20} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h1 className="font-heading text-lg font-semibold">Platform access denied</h1>
            <p className="text-sm text-muted-foreground">{reason}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={goBack}>
            <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
            Back
          </Button>
          <form method="POST" action="/auth/signout" onSubmit={onSignOut}>
            <Button type="submit" variant="outline" size="sm" className="gap-1.5">
              <HugeiconsIcon icon={Logout01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
              Sign out
            </Button>
          </form>
        </div>
      </Card>
    </div>
  );
}

export function AdminShell({
  access,
  defaultOpen,
  children,
}: {
  access: AuthorizedAdmin;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const { user, loading: authLoading } = useAuth();
  const liveAccess = useQuery(adminAccessOptions(access.userId));

  const identityChanged = Boolean(!authLoading && user && user.id !== access.userId)
    || Boolean(!authLoading && !user);

  const liveRevoked = liveAccess.data?.authorized === false;
  const effectiveAccess = liveAccess.data?.authorized ? liveAccess.data : access;

  useEffect(() => {
    if (identityChanged || liveRevoked) {
      clearAdminQueryCache(queryClient);
    }
  }, [identityChanged, liveRevoked, queryClient]);

  if (identityChanged) {
    return (
      <AdminAccessDeniedView
        reason="Your signed-in session changed. Sign in with an authorized Edra account to continue."
        onSignOut={() => clearAdminQueryCache(queryClient)}
      />
    );
  }

  if (liveRevoked) {
    return (
      <AdminAccessDeniedView
        reason="Your platform admin access is no longer active."
        onSignOut={() => clearAdminQueryCache(queryClient)}
      />
    );
  }

  const pageTitle = currentNavTitle(pathname);

  return (
    <AdminAccessCtx.Provider value={effectiveAccess}>
      <SidebarProvider
        defaultOpen={defaultOpen}
        className="h-svh min-h-0 overflow-hidden"
        style={{ "--sidebar-width": "calc(var(--spacing) * 68)", "--header-height": "calc(var(--spacing) * 16)" } as CSSProperties}
      >
        <AdminSidebar access={effectiveAccess} pathname={pathname} />
        <SidebarInset className="min-h-0 overflow-y-auto overscroll-none md:peer-data-[collapsible=icon]:ml-0!">
          <header className="sticky top-0 z-20 flex h-[var(--header-height,4rem)] shrink-0 items-center gap-2 border-b border-border bg-background px-4">
            <SidebarTrigger />
            <Separator orientation="vertical" className="mr-1 h-4" />
            <span className="truncate font-heading text-sm font-medium">{pageTitle}</span>
            <Badge variant="outline" className="hidden text-xs font-normal sm:inline-flex">
              {ROLE_LABELS[effectiveAccess.role]}
            </Badge>
            <div id={HEADER_ACTIONS_ID} className="ml-auto flex items-center gap-2" />
          </header>
          <main className="flex flex-1 flex-col">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </AdminAccessCtx.Provider>
  );
}

function AdminSidebar({ access, pathname }: { access: AuthorizedAdmin; pathname: string }) {
  const { setOpenMobile } = useSidebar();
  const queryClient = useQueryClient();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border px-3 py-3">
        <Link
          href="/"
          onClick={() => setOpenMobile(false)}
          className="flex items-center gap-2.5 rounded-md px-1 py-1 text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
            <HugeiconsIcon icon={UserSettings01Icon} size={18} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="min-w-0 truncate group-data-[collapsible=icon]:hidden">
            <span className="block truncate font-heading text-sm font-semibold">Edra Admin</span>
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(pathname, item.href);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                      <Link href={item.href} onClick={() => setOpenMobile(false)}>
                        <HugeiconsIcon icon={item.icon} size={18} strokeWidth={1.5} aria-hidden="true" />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-3">
        <div className="mb-2 flex flex-wrap gap-1.5 group-data-[collapsible=icon]:hidden">
          <Badge variant="secondary" className="text-[11px]">{ROLE_LABELS[access.role]}</Badge>
          {access.canEditCustomersBilling && <Badge variant="outline" className="text-[11px]">Billing edit</Badge>}
          {access.canManageAccess && <Badge variant="outline" className="text-[11px]">Access manager</Badge>}
        </div>
        <form
          method="POST"
          action="/auth/signout"
          onSubmit={() => clearAdminQueryCache(queryClient)}
          className="w-full"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="submit"
                variant="ghost"
                size="sm"
                className="w-full justify-start gap-2 text-sidebar-foreground/80 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
              >
                <HugeiconsIcon icon={Logout01Icon} size={18} strokeWidth={1.5} aria-hidden="true" />
                <span className="group-data-[collapsible=icon]:hidden">Sign out</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">Sign out of Edra Admin</TooltipContent>
          </Tooltip>
        </form>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
