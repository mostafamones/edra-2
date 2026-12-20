import { HugeiconsIcon } from "@hugeicons/react";
import { Megaphone01Icon } from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/modules/auth";
import { useAnnouncementComposer } from "@/modules/announcements";
import { useCanonicalHref } from "../use-routing";
import { canViewStaffItem, STAFF_CREATE_ITEMS } from "../manifest";
import { icons } from "./quick-create";

// The daily repeats, in order: every class starts a session; announcements and weekly work follow.
const daily: Record<string, string> = { "/app/schedules?start=open": "Start session", "/app/assignments/new": "New assignment" };

/** The most repeated Quick Create entries the viewer's role allows, as buttons, with the announcement composer second. */
export function QuickActions() {
  const href = useCanonicalHref();
  const { activeAcademy } = useAuth();
  const composer = useAnnouncementComposer();
  const [first, ...rest] = Object.keys(daily).flatMap(path => STAFF_CREATE_ITEMS.filter(item => item.href === path && canViewStaffItem(item, activeAcademy?.role ?? null)));
  const link = (item: NonNullable<typeof first>, primary: boolean) => <Button key={item.href} asChild variant={primary ? "default" : "outline"} size="sm">
    <Link href={href(item.href)}><HugeiconsIcon icon={icons[item.icon]} strokeWidth={1.5} aria-hidden="true" />{daily[item.href]}</Link>
  </Button>;
  return <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
    {first && link(first, true)}
    {composer && <Button type="button" variant={first ? "outline" : "default"} size="sm" disabled={composer.opening} onClick={() => composer.open()}>
      <HugeiconsIcon icon={Megaphone01Icon} strokeWidth={1.5} aria-hidden="true" />Announcement
    </Button>}
    {rest.map(item => link(item, false))}
  </nav>;
}
