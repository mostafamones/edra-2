import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { AiChat02Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import type { BrandIcon } from "./index";
import { MonoAnthropic, MonoGooglegemini, MonoOpenai } from "./mono";

/** Provider marks matched from an assistant's client label; other assistants get the generic AI icon. */
const PROVIDERS: { match: RegExp; Icon: (props: BrandIcon) => ReactNode }[] = [
  { match: /chatgpt|openai/i, Icon: MonoOpenai },
  { match: /claude|anthropic/i, Icon: MonoAnthropic },
  { match: /gemini|google/i, Icon: MonoGooglegemini },
];

export function AssistantMark({ label, className, iconClassName }: { label: string; className?: string; iconClassName?: string }) {
  const Icon = PROVIDERS.find(provider => provider.match.test(label))?.Icon;
  return (
    <span aria-hidden="true" className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted/60", Icon ? "text-foreground" : "text-muted-foreground", className)}>
      {Icon ? <Icon className={cn("size-[1.125rem]", iconClassName)} /> : <HugeiconsIcon icon={AiChat02Icon} strokeWidth={1.5} className={cn("size-5", iconClassName)} />}
    </span>
  );
}
