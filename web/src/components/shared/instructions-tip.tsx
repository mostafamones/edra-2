import { IconInfoCircle } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type Section = { title?: string; text: string };

/** Authored instructions behind an info button beside a question; renders nothing when every section is empty. */
export function InstructionsTip({ sections, label = "Instructions" }: { sections: Section[]; label?: string }) {
  const shown = sections.filter((section) => section.text.trim());
  if (shown.length === 0) return null;
  return (
    <TooltipProvider delayDuration={450}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="outline" size="icon-sm" className="shrink-0" aria-label={label}>
            <IconInfoCircle aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="flex max-h-[60svh] max-w-80 flex-col gap-2 overflow-y-auto text-left break-words whitespace-pre-wrap">
          {shown.map((section, index) => (
            <div key={index}>
              {shown.length > 1 && section.title && <p className="font-medium">{section.title}</p>}
              <p>{section.text}</p>
            </div>
          ))}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
