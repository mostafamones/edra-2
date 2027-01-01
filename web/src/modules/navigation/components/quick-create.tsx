import { useCanonicalHref } from "../use-routing";

import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, AssignmentsIcon, Calendar03Icon, File01Icon, StudentsIcon, TeachingIcon } from "@hugeicons/core-free-icons";
import type { ComponentProps } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { artworkLook } from "@/lib/artwork";
import { cn } from "@/lib/utils";
import { useAuth } from "@/modules/auth";

import { canViewStaffItem, STAFF_CREATE_ITEMS } from "../manifest";

export const icons: Record<string, ComponentProps<typeof HugeiconsIcon>["icon"]> = {
  students: StudentsIcon,
  sessions: TeachingIcon,
  schedules: Calendar03Icon,
  assignments: AssignmentsIcon,
  exams: File01Icon,
};

/** `labeled` shows the full "Quick Create" button while the sidebar is expanded (Home, where search moves to the header). */
export function QuickCreate({ labeled = false }: { labeled?: boolean }) {
  const href = useCanonicalHref();
  const { activeAcademy } = useAuth();
  const { setOpenMobile, state } = useSidebar();
  // Matches the active academy's tile: its banner gradient with the banner's accent; the primary color until known.
  // The gradient starts at the border box so the button's transparent border shows no seam.
  const look = artworkLook(activeAcademy?.bannerArtwork, activeAcademy?.bannerColor);
  const academyColors = look ? { style: { background: look.background, backgroundOrigin: "border-box", color: look.accent }, className: "hover:brightness-125" } : { style: undefined, className: "" };
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            {labeled ? <Button type="button" size="sm" style={academyColors.style} className={cn("flex-1 gap-0 overflow-hidden transition-[filter] group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-full group-data-[collapsible=icon]:flex-none group-data-[collapsible=icon]:px-0", academyColors.className)}>
              <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />
              {/* The label's width grows and shrinks with the rail (same timing), so the centred icon glides instead of jumping;
                  its text fades in once there is room and vanishes at once on collapse. The gap sits inside the clipped span so the
                  collapsed track is truly zero and the icon stays centred. */}
              <span className="grid grid-cols-[1fr] transition-[grid-template-columns] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-[collapsible=icon]:grid-cols-[0fr] motion-reduce:transition-none">
                <span className="overflow-hidden whitespace-nowrap transition-opacity delay-150 duration-150 group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:delay-0 group-data-[collapsible=icon]:duration-0 motion-reduce:transition-none"><span className="ps-1.5">Quick Create</span></span>
              </span>
            </Button> : <Button type="button" size="icon-sm" aria-label="Quick Create" style={academyColors.style} className={cn("transition-[filter]", academyColors.className)}>
              <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" />
            </Button>}
          </DropdownMenuTrigger>
        </TooltipTrigger>
        {(!labeled || state === "collapsed") && <TooltipContent side="right" sideOffset={8}>Quick Create</TooltipContent>}
      </Tooltip>
      <DropdownMenuContent align="start" side="bottom" className="min-w-48">
        {STAFF_CREATE_ITEMS.filter((item) => canViewStaffItem(item, activeAcademy?.role ?? null)).map((item) => (
          <DropdownMenuItem key={item.href} asChild>
            <Link href={href(item.href)} onClick={() => setOpenMobile(false)} className="gap-2 py-2">
              <HugeiconsIcon icon={icons[item.icon]} className="size-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
