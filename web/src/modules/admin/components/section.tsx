import type { ReactNode } from "react";
import { SectionHeader } from "@/components/shared/section-header";
import { cn } from "@/lib/utils";

/** A titled admin section shaped like a settings group; `bare` keeps tables and lists off a card. */
export function AdminSection({ title, action, bare, className, children }: {
  title: string;
  action?: ReactNode;
  bare?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-2", className)}>
      <SectionHeader as="h2" size="base" title={title} action={action} />
      <div className={bare ? "min-w-0" : "min-w-0 overflow-hidden rounded-lg bg-card"}>{children}</div>
    </section>
  );
}

/** Stat tiles inside one section, separated by hairlines instead of separate cards. */
export const STAT_GRID = "grid grid-cols-1 gap-px bg-border/60";
export const STAT_TILE = "relative isolate flex flex-col gap-1.5 overflow-hidden bg-card p-4";
