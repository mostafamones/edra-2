import { cn } from "@/lib/utils";

/** Taller inputs for settings forms and sheets; the filled look itself lives in the Input and InputGroup primitives. */
export const FILLED_INPUTS = cn("[&_[data-slot=input]]:h-10");

/** Outlined, transparent inputs for controls inside a filled card, like border cards: the fill would vanish there. */
export const OUTLINED_INPUTS = cn(
  "[&_[data-slot=input-group]]:border-border [&_[data-slot=input-group]]:bg-transparent",
  "[&_[data-slot=input-group]:has([data-slot=input-group-control]:focus-visible)]:border-ring [&_[data-slot=input-group]:has([data-slot=input-group-control]:focus-visible)]:bg-transparent",
  "[&_[data-slot=input-group]:has([data-slot=input-group-control]:focus-visible)]:ring-3 [&_[data-slot=input-group]:has([data-slot=input-group-control]:focus-visible)]:ring-ring/50",
  "[&_[data-slot=input]:not([data-slot=input-group-control])]:border-border [&_[data-slot=input]:not([data-slot=input-group-control])]:bg-transparent",
  "[&_[data-slot=input]:not([data-slot=input-group-control]):focus-visible]:border-ring [&_[data-slot=input]:not([data-slot=input-group-control]):focus-visible]:bg-transparent",
  "[&_[data-slot=input]:not([data-slot=input-group-control]):focus-visible]:ring-3 [&_[data-slot=input]:not([data-slot=input-group-control]):focus-visible]:ring-ring/50",
);
