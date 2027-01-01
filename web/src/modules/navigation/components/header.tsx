import { usePortalPath, useCanonicalHref } from "../use-routing";

import Link from "@/components/shared/link";
import { usePathname } from "@/lib/navigation";
import { Fragment } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Home07Icon } from "@hugeicons/core-free-icons";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/shared/sidebar-trigger";
import { useBreadcrumbOverride, useBreadcrumbParent, useBreadcrumbTrailValue } from "@/components/shared/breadcrumb-title";
import { HEADER_ACTIONS_ID } from "@/components/shared/header-actions";
import { SearchMenu } from "../search/menu";
import { ConcernLauncher } from "@/modules/concerns/shell";

import { findStaffItem, findStudentItem, parentHref } from "../manifest";
import { studentBreadcrumbs } from "../student-breadcrumbs";

export function PortalHeader({ portal, academies = [] }: { portal: "staff" | "student"; academies?: { slug: string; name: string }[] }) {
  const href = useCanonicalHref();
  const pathname = usePortalPath(portal);
  const override = useBreadcrumbOverride();
  const overrideParent = useBreadcrumbParent();
  const overrideTrail = useBreadcrumbTrailValue();
  const publicPath = usePathname();
  const homeHref = portal === "staff" ? "/app" : "/learn";
  const homeLabel = "Home";
  const item = portal === "staff" ? findStaffItem(pathname) : findStudentItem(pathname);
  const parent = portal === "staff" ? parentHref(pathname) : undefined;
  const inManagement = portal === "staff" && pathname.startsWith("/app/manage/");
  const parentItem = parent && parent !== homeHref && !inManagement ? findStaffItem(parent) : undefined;
  const title = override ?? item?.label ?? (portal === "staff" && pathname === "/app/students/import" ? "Review Import" : portal === "staff" && pathname === "/app/students/imports" ? "Import logs" : portal === "staff" && /^\/app\/schedules\/[^/]+\/edit$/.test(pathname) ? "Edit schedule" : homeLabel);
  const studentCrumbs = portal === "student" ? studentBreadcrumbs(publicPath, academies) : [];
  if (studentCrumbs.length && override) studentCrumbs[studentCrumbs.length - 1].label = override;
  if (studentCrumbs.length > 2 && overrideParent) studentCrumbs[studentCrumbs.length - 2] = overrideParent;

  return (
    <header className="sticky top-0 z-20 flex h-[var(--header-height,4rem)] shrink-0 items-center gap-2 border-b border-border bg-background px-4">
      <SidebarTrigger />
      <Separator
        orientation="vertical"
        className="h-6 rounded-full mr-2"
        style={{ alignSelf: "center" }}
      />
      {/* Home has no trail, so search takes its place; the sidebar hides its copy there to keep one shortcut owner. */}
      {pathname === homeHref ? <div className="flex min-w-0 flex-1 md:max-w-lg">{portal === "staff" ? <SearchMenu platform="staff" className="h-9 px-3" /> : <SearchMenu platform="student" academies={academies} className="h-9 px-3" />}</div> : <Breadcrumb className="min-w-0 font-heading">
        <BreadcrumbList className="flex-nowrap overflow-hidden">
          {portal === "student" ? studentCrumbs.map((crumb, index) => (
            <Fragment key={`${index}-${crumb.label}`}>
              {index > 0 && <BreadcrumbSeparator />}
              <BreadcrumbItem className="min-w-0">{crumb.href ? <BreadcrumbLink asChild><Link className="truncate" href={crumb.href} aria-label={index === 0 ? crumb.label : undefined}>{index === 0 ? <HugeiconsIcon icon={Home07Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /> : crumb.label}</Link></BreadcrumbLink> : <BreadcrumbPage className="truncate font-semibold">{crumb.label}</BreadcrumbPage>}</BreadcrumbItem>
            </Fragment>
          )) : <>
          {pathname !== homeHref ? (
            <>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href={href(homeHref)} aria-label={homeLabel}>
                    <HugeiconsIcon icon={Home07Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                  </Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </>
          ) : null}
          {overrideTrail && overrideTrail.length > 0 ? overrideTrail.map((segment, index) => {
            const isLast = index === overrideTrail.length - 1;
            return (
              <Fragment key={`${index}-${segment.label}`}>
                {index > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem className="min-w-0">
                  {isLast ? (
                    <BreadcrumbPage dir="auto" className="truncate font-semibold">{segment.label}</BreadcrumbPage>
                  ) : segment.onClick ? (
                    <BreadcrumbLink asChild>
                      <button type="button" dir="auto" className="cursor-pointer truncate" onClick={segment.onClick}>{segment.label}</button>
                    </BreadcrumbLink>
                  ) : segment.href ? (
                    <BreadcrumbLink asChild>
                      <Link dir="auto" className="truncate" href={segment.href}>{segment.label}</Link>
                    </BreadcrumbLink>
                  ) : (
                    <span dir="auto" className="truncate">{segment.label}</span>
                  )}
                </BreadcrumbItem>
              </Fragment>
            );
          }) : <>
          {overrideParent || parentItem ? (
            <>
              <BreadcrumbItem>
                {/* A page-published parent is already a public href, such as the Assessments list with its state. */}
                <BreadcrumbLink asChild>{overrideParent ? <Link href={overrideParent.href}>{overrideParent.label}</Link> : <Link href={href(parentItem!.href)}>{parentItem!.label}</Link>}</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
            </>
          ) : null}
          <BreadcrumbItem><BreadcrumbPage className="font-semibold">{title}</BreadcrumbPage></BreadcrumbItem>
          </>}
          </>}
        </BreadcrumbList>
      </Breadcrumb>}
      <div id={HEADER_ACTIONS_ID} className="ml-auto flex items-center gap-2" />
      <ConcernLauncher />
    </header>
  );
}
