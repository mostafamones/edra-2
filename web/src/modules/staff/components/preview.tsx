import { useState, type ReactNode } from "react";
import { Message01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import { cn } from "@/lib/utils";
import { useDirectMessage } from "@/components/shared/direct-message";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyRole } from "@/modules/academies/roles";
import { ROLE_LABELS } from "../format";

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

type Props = {
  userId?: string;
  name: string;
  avatarUrl?: string;
  role?: AcademyRole;
  /** Shows the avatar beside the name; the name alone otherwise. */
  withAvatar?: boolean;
  /** Extra controls in the popover, such as messaging the staff member. */
  actions?: ReactNode;
  /** Custom trigger element; defaults to the subtle name/avatar button. */
  trigger?: ReactNode;
  onOpenChange?: (open: boolean) => void;
  className?: string;
};

/** A staff member's name, optionally with their avatar, that opens a profile popover. */
export function StaffPreview({ userId, name, avatarUrl, role, withAvatar = false, actions, trigger, onOpenChange, className }: Props) {
  const [open, setOpen] = useState(false);
  const directMessage = useDirectMessage();
  const canMessage = Boolean(userId && directMessage && userId !== directMessage.userId);
  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        {trigger ?? (
          <button
            type="button"
            className={cn(
              "-mx-1 inline-flex max-w-full min-w-0 items-center gap-2 rounded-full py-0.5 text-left outline-none text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
              withAvatar ? "pr-2.5 pl-0.5" : "px-1.5",
              className,
            )}
          >
            {withAvatar && (
              <Avatar size="sm" aria-hidden="true">
                <AvatarImage src={avatarUrl} alt="" />
                <AvatarFallback>{initials(name)}</AvatarFallback>
              </Avatar>
            )}
            <span dir="auto" className="truncate">{name}</span>
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <div className="flex items-center gap-3">
          <Avatar size="lg" aria-hidden="true">
            <AvatarImage src={avatarUrl} alt="" />
            <AvatarFallback>{initials(name)}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-1 flex-col">
            <span dir="auto" className="truncate font-semibold">{name}</span>
            {role && <span className="text-sm text-muted-foreground">{ROLE_LABELS[role]}</span>}
          </div>
          {canMessage && userId && directMessage && (
            <TooltipProvider delayDuration={350}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    aria-label={`Message ${name}`}
                    onClick={() => {
                      handleOpenChange(false);
                      directMessage.startDirect({ userId, name, avatarUrl });
                    }}
                  >
                    <HugeiconsIcon icon={Message01Icon} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Message</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </div>
        {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
      </PopoverContent>
    </Popover>
  );
}
