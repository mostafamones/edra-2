import { HugeiconsIcon } from "@hugeicons/react";
import Link from "@/components/shared/link";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/modules/auth";
import { useCanonicalHref } from "../use-routing";
import { canViewStaffItem, STAFF_CREATE_ITEMS } from "../manifest";
import { icons } from "./quick-create";

// The daily repeats, in order: every class starts a session; enrollment and weekly work follow.
const daily: Record<string, string> = { "/app/schedules?start=open": "Start session", "/app/students/new": "Add student", "/app/assignments/new": "New assignment" };

/** The most repeated Quick Create entries the viewer's role allows, as buttons. */
export function QuickActions() {
  const href = useCanonicalHref();
  const { activeAcademy } = useAuth();
  return <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
    {Object.keys(daily).flatMap(path => STAFF_CREATE_ITEMS.filter(item => item.href === path && canViewStaffItem(item, activeAcademy?.role ?? null))).map((item, index) => <Button key={item.href} asChild variant={index === 0 ? "default" : "outline"} size="sm">
      <Link href={href(item.href)}><HugeiconsIcon icon={icons[item.icon]} strokeWidth={1.5} aria-hidden="true" />{daily[item.href]}</Link>
    </Button>)}
  </nav>;
}
