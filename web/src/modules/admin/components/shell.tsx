import type { CSSProperties, ReactNode } from "react";
import { createContext, useContext, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowLeftRightIcon,
  Building03Icon,
  ChartHistogramIcon,
  Flag02Icon,
  Home07Icon,
  LockKeyholeIcon,
  Logout01Icon,
  UserSettings01Icon,
} from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { HEADER_ACTIONS_ID } from "@/components/shared/header-actions";
import { SidebarTrigger } from "@/components/shared/sidebar-trigger";
import { BreadcrumbTitleProvider, useBreadcrumbOverride } from "@/components/shared/breadcrumb-title";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
  useSidebar,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePathname } from "@/lib/navigation";
import { platformOrigin } from "@/lib/routing";
import { useAccountProfile } from "@/modules/account";
import { useAuth } from "@/modules/auth";
import { ConcernLauncher, ConcernPanelProvider } from "@/modules/concerns";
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
  { href: "/", label: "Overview", icon: Home07Icon },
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

  return (
    <AdminAccessCtx.Provider value={effectiveAccess}>
      <ConcernPanelProvider>
        <SidebarProvider
          defaultOpen={defaultOpen}
          className="h-svh min-h-0 overflow-hidden"
          style={{ "--sidebar-width": "calc(var(--spacing) * 68)", "--header-height": "calc(var(--spacing) * 16)" } as CSSProperties}
        >
          <AdminSidebar access={effectiveAccess} pathname={pathname} />
          <BreadcrumbTitleProvider>
            <SidebarInset className="min-h-0 overflow-y-auto overscroll-none md:peer-data-[collapsible=icon]:ml-0!">
              <AdminHeader pathname={pathname} />
              <main className="flex flex-1 flex-col">{children}</main>
            </SidebarInset>
          </BreadcrumbTitleProvider>
        </SidebarProvider>
      </ConcernPanelProvider>
    </AdminAccessCtx.Provider>
  );
}

/** Mirrors the staff portal header: trigger, centred divider, breadcrumb trail, page actions, concerns. */
function AdminHeader({ pathname }: { pathname: string }) {
  const override = useBreadcrumbOverride();
  const nav = NAV_ITEMS.find((item) => item.href !== "/" && isNavActive(pathname, item.href));
  const title = override ?? currentNavTitle(pathname);
  const parent = nav && pathname !== nav.href ? nav : null;

  return (
    <header className="sticky top-0 z-20 flex h-[var(--header-height,4rem)] shrink-0 items-center gap-2 border-b border-border bg-background px-4">
      <SidebarTrigger />
      <Separator orientation="vertical" className="mr-2 h-6 rounded-full" style={{ alignSelf: "center" }} />
      <Breadcrumb className="min-w-0 font-heading">
        <BreadcrumbList className="flex-nowrap overflow-hidden">
          {pathname !== "/" && (
            <>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/" aria-label="Overview">
                    <HugeiconsIcon icon={Home07Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </>
          )}
          {parent && (
            <>
              <BreadcrumbItem>
                <BreadcrumbLink asChild><Link href={parent.href}>{parent.label}</Link></BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </>
          )}
          <BreadcrumbItem className="min-w-0"><BreadcrumbPage className="truncate font-semibold">{title}</BreadcrumbPage></BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div id={HEADER_ACTIONS_ID} className="ml-auto flex items-center gap-2" />
      <ConcernLauncher />
    </header>
  );
}

function AdminSidebar({ access, pathname }: { access: AuthorizedAdmin; pathname: string }) {
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon" variant="inset" className="group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]">
      <SidebarHeader>
        <SidebarMenu className="-mx-2 w-auto min-h-12 justify-center">
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" className="w-full font-heading group-data-[collapsible=icon]:ms-2">
              <Link href="/" onClick={() => setOpenMobile(false)}>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <HugeiconsIcon icon={UserSettings01Icon} size={18} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="grid min-w-0 flex-1 text-left leading-tight">
                  <span className="truncate text-base font-medium">Edra Admin</span>
                  <span className="truncate text-xs text-muted-foreground">{ROLE_LABELS[access.role]}</span>
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(pathname, item.href);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={active} tooltip={item.label} className="text-sidebar-foreground/75">
                      <Link href={item.href} onClick={() => setOpenMobile(false)} aria-current={active ? "page" : undefined}>
                        <HugeiconsIcon icon={item.icon} strokeWidth={1.5} aria-hidden="true" />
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

      <SidebarFooter>
        <AdminFooter access={access} />
      </SidebarFooter>
    </Sidebar>
  );
}

/** Same footer shape as the staff portal: actions on the left, the profile picture on the right. */
function AdminFooter({ access }: { access: AuthorizedAdmin }) {
  const queryClient = useQueryClient();
  const { user, academies } = useAuth();
  const account = useAccountProfile();
  const signOutForm = useRef<HTMLFormElement>(null);
  const name = account.name ?? "Your account";
  const contact = user?.phone || user?.email || "";
  const initials = account.name?.slice(0, 1).toUpperCase() ?? "E";
  // Only real academy memberships lead back to the staff app; the internal Edra Team does not.
  const hasStaffAcademy = academies.some((academy) => !academy.platformTeam);

  return (
    <div className="flex items-center gap-0 rounded-lg py-1 group-data-[collapsible=icon]:justify-center">
      {hasStaffAcademy && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="ghost" size="icon" className="text-sidebar-foreground/75 group-data-[collapsible=icon]:hidden">
              <a href={platformOrigin("staff")} aria-label="Back to staff">
                <HugeiconsIcon icon={ArrowLeftRightIcon} size={20} strokeWidth={1.5} aria-hidden="true" />
              </a>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">Back to staff</TooltipContent>
        </Tooltip>
      )}
      <div className="flex-1 group-data-[collapsible=icon]:hidden" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Account menu" className="rounded-full">
            <Avatar className="size-8">
              <AvatarImage src={account.avatarUrl} alt="" />
              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
            </Avatar>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" sideOffset={12}
          className="w-60 max-w-[calc(100vw-2rem)] **:data-[variant=destructive]:text-destructive! **:data-[variant=destructive]:**:text-destructive!">
          <DropdownMenuLabel className="flex items-center gap-3 p-2 font-normal">
            <Avatar className="size-10 shrink-0">
              <AvatarImage src={account.avatarUrl} alt="" />
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-foreground">{name}</p>
              <p className="truncate text-xs text-muted-foreground">{contact || ROLE_LABELS[access.role]}</p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {hasStaffAcademy && (
            <DropdownMenuItem asChild>
              <a href={platformOrigin("staff")} className="gap-2 py-2">
                <HugeiconsIcon icon={ArrowLeftRightIcon} size={18} strokeWidth={1.5} aria-hidden="true" />
                Back to staff
              </a>
            </DropdownMenuItem>
          )}
          <form ref={signOutForm} action="/auth/signout" method="post" onSubmit={() => clearAdminQueryCache(queryClient)}>
            <DropdownMenuItem variant="destructive" className="gap-2 py-2" onSelect={(event) => {
              // Keep the menu (and form) mounted until the browser has submitted.
              event.preventDefault();
              signOutForm.current?.requestSubmit();
            }}>
              <HugeiconsIcon icon={Logout01Icon} size={18} strokeWidth={1.5} aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </form>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
