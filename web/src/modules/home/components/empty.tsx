import { HugeiconsIcon } from "@hugeicons/react";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

/** A card's empty state: the shadcn Empty with an icon and title, filling the space the content would use. */
export function HomeEmpty({ icon, title, className = "" }: { icon: Parameters<typeof HugeiconsIcon>[0]["icon"]; title: string; className?: string }) {
  return <Empty className={`gap-3 p-6 ${className}`}>
    <EmptyHeader className="gap-1"><EmptyMedia variant="icon"><HugeiconsIcon icon={icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia><EmptyTitle className="text-sm font-medium">{title}</EmptyTitle></EmptyHeader>
  </Empty>;
}
