import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, ArrowLeftRightIcon, ComputerTerminal01Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import { EdraMark } from "@/components/shared/edra-mark";
import Link from "@/components/shared/link";
import { Button } from "@/components/ui/button";

/** Shared frame for the pages where another app asks for access to Edra: assistant connections and developer tools. */
export function ConsentHeader({ mark, title, children }: { mark: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <div className="flex items-center gap-3" aria-hidden="true">
        {mark}
        <HugeiconsIcon icon={ArrowLeftRightIcon} strokeWidth={1.5} className="size-4 text-muted-foreground" />
        <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <EdraMark className="size-6" />
        </span>
      </div>
      <div className="flex flex-col items-center gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export function TerminalMark() {
  return (
    <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-foreground">
      <HugeiconsIcon icon={ComputerTerminal01Icon} strokeWidth={1.5} className="size-6" />
    </span>
  );
}

/** A titled group of rows in one bordered box. */
export function ConsentList({ label, aside, children, className }: { label: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <h2 className="font-medium">{label}</h2>
        {aside && <span className="text-muted-foreground tabular-nums">{aside}</span>}
      </div>
      <ul className={cn("divide-y rounded-lg border text-sm", className)}>{children}</ul>
    </section>
  );
}

export function ConsentFailure({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground" aria-hidden="true">
        <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} className="size-6" />
      </span>
      <p role="alert" className="text-lg font-medium text-balance">{message}</p>
      <Button asChild variant="outline"><Link href="/">Go to Edra</Link></Button>
    </div>
  );
}
