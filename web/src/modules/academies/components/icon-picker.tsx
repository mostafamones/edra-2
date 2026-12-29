import { useState, type ReactNode } from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";

import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { ACADEMY_ICON_GROUPS, ACADEMY_ICONS } from "../icons";

/** The selected academy icon's label and component, falling back to School for an unknown id. */
export function academyIconOption(icon: string) {
  return ACADEMY_ICONS[icon as keyof typeof ACADEMY_ICONS] ?? ACADEMY_ICONS.school;
}

/**
 * A searchable, grouped grid of every academy icon in a popover. `children` is the trigger (a button); choosing an
 * icon closes the popover.
 */
export function AcademyIconPicker({ value, onChange, align = "start", children }: {
  value: string; onChange: (icon: string) => void; align?: "start" | "center" | "end"; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const options = Object.entries(ACADEMY_ICONS).filter(([id, option]) => !needle || `${id} ${option.label} ${option.group} ${option.keywords}`.toLowerCase().includes(needle));
  const groups = needle ? [{ name: null, options }] : ACADEMY_ICON_GROUPS.map(name => ({ name, options: options.filter(([, option]) => option.group === name) }));
  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) setQuery(""); }}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align={align} className="w-[min(23rem,calc(100vw-2rem))] gap-0 p-0">
        <div className="border-b p-2">
          <InputGroup className="h-9">
            <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search icons" aria-label="Search icons" />
          </InputGroup>
        </div>
        <RadioGroupPrimitive.Root value={value} onValueChange={(next) => { onChange(next); setOpen(false); setQuery(""); }} aria-label="Icon"
          className="flex max-h-80 flex-col gap-3 overflow-y-auto overscroll-contain p-2">
          {options.length === 0 && <p role="status" className="py-6 text-center text-sm text-muted-foreground">No icons found</p>}
          {groups.filter(group => group.options.length).map(group => (
            <div key={group.name ?? "results"} className="flex flex-col gap-1.5">
              {group.name && <p className="px-1 text-xs font-medium text-muted-foreground">{group.name}</p>}
              <div className="grid grid-cols-8 gap-1">
                {group.options.map(([id, option]) => (
                  <Tooltip key={id} delayDuration={400}>
                    <TooltipTrigger asChild>
                      <RadioGroupPrimitive.Item value={id} aria-label={option.label}
                        className="flex aspect-square items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=checked]:bg-primary/10 data-[state=checked]:text-primary">
                        <option.Icon className="size-5" aria-hidden="true" />
                      </RadioGroupPrimitive.Item>
                    </TooltipTrigger>
                    <TooltipContent>{option.label}</TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </div>
          ))}
        </RadioGroupPrimitive.Root>
      </PopoverContent>
    </Popover>
  );
}
