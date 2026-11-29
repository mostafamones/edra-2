import type { ReactNode } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AcademyRole } from "@/modules/academies/roles";
import { ROLE_LABELS } from "../format";

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

type Props = {
  name: string;
  avatarUrl?: string;
  role?: AcademyRole;
  /** Shows the avatar beside the name; the name alone otherwise. */
  withAvatar?: boolean;
  /** Extra controls in the popover, such as messaging the staff member. */
  actions?: ReactNode;
  className?: string;
};

/** A staff member's name, optionally with their avatar, that opens a profile popover. */
export function StaffPreview({ name, avatarUrl, role, withAvatar = false, actions, className = "" }: Props) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={`-mx-1 inline-flex max-w-full min-w-0 items-center gap-2 rounded-full py-0.5 text-left outline-none text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 ${withAvatar ? "pr-2.5 pl-0.5" : "px-1.5"} ${className}`}>
          {withAvatar && (
            <Avatar size="sm" aria-hidden="true">
              <AvatarImage src={avatarUrl} alt="" />
              <AvatarFallback>{initials(name)}</AvatarFallback>
            </Avatar>
          )}
          <span dir="auto" className="truncate">{name}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <div className="flex items-center gap-3">
          <Avatar size="lg" aria-hidden="true">
            <AvatarImage src={avatarUrl} alt="" />
            <AvatarFallback>{initials(name)}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col">
            <span dir="auto" className="truncate font-semibold">{name}</span>
            {role && <span className="text-sm text-muted-foreground">{ROLE_LABELS[role]}</span>}
          </div>
        </div>
        {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
      </PopoverContent>
    </Popover>
  );
}
