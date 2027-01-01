import { useRef } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Logout01Icon, Settings01Icon } from "@hugeicons/core-free-icons";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSidebar } from "@/components/ui/sidebar";
import { useAccountProfile } from "@/modules/account/queries";
import { useAuth } from "@/modules/auth";
import { DeveloperModeButton } from "@/modules/development/components/footer-button";
import { StudentNotifications } from "@/modules/announcements/components/student-inbox";
import { NotificationBell } from "@/modules/notifications/shell";

import { useCanonicalHref } from "../use-routing";

/** Portal footer; the collapsed sidebar keeps Manage (staff) above the account trigger, sliding between the two layouts. */
export function PortalFooter({ portal = "staff" }: { portal?: "staff" | "student" }) {
  const href = useCanonicalHref();
  const { setOpenMobile } = useSidebar();

  const staff = portal === "staff";
  // Absolutely placed so collapsing slides Manage up above the account trigger on the GPU compositor. In the collapsed rail
  // the footer is 2rem wide, so the account trigger stays anchored at end-0 and Manage moves by a fixed offset.
  // Same duration and curve as the sidebar's width, so both buttons move with the rail as one motion.
  const slide = "absolute transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none";
  return (
    <div className={`relative h-11 transition-[height] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${staff ? "group-data-[collapsible=icon]:h-[5.5rem]" : ""}`}>
      {staff && <Button asChild variant="ghost" size="icon" className={`${slide} start-0 bottom-1 text-sidebar-foreground/90 group-data-[collapsible=icon]:-translate-y-11 ltr:group-data-[collapsible=icon]:-translate-x-0.5 rtl:group-data-[collapsible=icon]:translate-x-0.5 dark:text-sidebar-foreground/75`} aria-label="Manage">
        <Link href={href("/app/manage/academy")} onClick={() => setOpenMobile(false)}>
          <HugeiconsIcon icon={Settings01Icon} size={20} strokeWidth={1.5} aria-hidden="true" />
        </Link>
      </Button>}
      {/* Fades out at once on collapse and back in once Manage has slid clear, so the two never overlap. */}
      <div className={`absolute inset-y-0 flex items-center transition-[opacity,visibility] delay-150 duration-150 group-data-[collapsible=icon]:invisible group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:delay-0 group-data-[collapsible=icon]:duration-75 motion-reduce:transition-none ${staff ? "start-9" : "start-0"}`}>
        {staff ? <NotificationBell /> : <StudentNotifications />}
        <DeveloperModeButton />
      </div>
      <span className="absolute end-0 bottom-1.5 flex">
        <ProfileMenu portal={portal} />
      </span>
    </div>
  );
}

function ProfileMenu({ portal }: { portal: "staff" | "student" }) {
  const href = useCanonicalHref();
  const { user } = useAuth();
  const { setOpenMobile } = useSidebar();
  const account = useAccountProfile();
  const signOutForm = useRef<HTMLFormElement>(null);
  const name = account.name ?? "Your account";
  const contact = user?.phone || user?.email || "";
  const initials = account.name?.slice(0, 1).toUpperCase() ?? "E";

  return (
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
            <p className="truncate font-medium text-foreground text-[13px]">{name}</p>
            {contact && <p className="truncate text-xs text-muted-foreground">{contact}</p>}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={href(portal === "staff" ? "/app/manage/account" : "/learn/profile")} onClick={() => setOpenMobile(false)} className="gap-2 py-2">
            <HugeiconsIcon icon={Settings01Icon} size={18} strokeWidth={1.5} aria-hidden="true" />
            Account Settings
          </Link>
        </DropdownMenuItem>
        <form ref={signOutForm} action="/auth/signout" method="post">
          <DropdownMenuItem variant="destructive" className="gap-2 py-2" onSelect={(event) => {
            event.preventDefault();
            signOutForm.current?.requestSubmit();
          }}>
            <HugeiconsIcon icon={Logout01Icon} size={18} strokeWidth={1.5} aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
