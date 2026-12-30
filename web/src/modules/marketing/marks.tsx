import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/** Exercise-book palette, shared by every part of this landing variant. */
export const paperStyles = `
.cl-paper {
  --paper: #fbfcfe; --sheet: #ffffff; --rule: #dde7f5; --margin: #e5675b; --ink: #18243c; --ink-soft: #57637b;
  --tick: #12804a; --pencil: #8b95a7; --tape: rgb(244 227 160 / 0.7);
}
.dark .cl-paper {
  --paper: #060606; --sheet: #111111; --rule: rgb(255 255 255 / 0.055); --margin: #f0705f; --ink: #f2f2f2; --ink-soft: #a3a3a3;
  --tick: #4ade80; --pencil: #6e6e6e; --tape: rgb(222 206 140 / 0.42);
  background-image:
    radial-gradient(70rem 40rem at 78% -8%, rgb(74 222 128 / 0.07), transparent 65%),
    radial-gradient(50rem 30rem at 0% 30%, rgb(255 255 255 / 0.035), transparent 70%),
    linear-gradient(to bottom, #0b0b0b, #050505 30%, #080808 70%, #040404);
}
/* The hero copy settles in on first paint. CSS-only, so it also plays without JavaScript. */
@keyframes cl-rise { from { opacity: 0.001; translate: 0 18px; } }
@media (prefers-reduced-motion: no-preference) {
  .cl-rise { animation: cl-rise 0.9s cubic-bezier(.2,.7,.2,1) backwards; }
}
/* Paper sheets: the register, slips and quizzes lying on the page. In dark they are dark card stock, not white paper. */
.cl-sheet {
  --sheet: #f8fafd; --ink: #18243c; --ink-soft: #57637b; --rule: #dde7f5; --tick: #12804a; --margin: #d4503f;
  color: var(--ink); background-color: var(--sheet);
}
.dark .cl-sheet {
  --sheet: #121212; --ink: #f2f2f2; --ink-soft: #a3a3a3; --rule: rgb(255 255 255 / 0.07); --tick: #4ade80; --margin: #f0705f;
  background-image: linear-gradient(to bottom, rgb(255 255 255 / 0.035), transparent 40%);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06);
}
/* Phone screens stay dark in both themes. */
.cl-screen {
  --sheet: #0a0a0a; --paper: #161616; --ink: #f2f2f2; --ink-soft: #a3a3a3; --rule: #262626; --tick: #5ee59a; --margin: #ef7a6e;
  color: var(--ink);
}
.cl-grain {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}
.cl-ruled {
  background-image: repeating-linear-gradient(to bottom, transparent 0 calc(2rem - 1px), var(--rule) calc(2rem - 1px) 2rem);
}
.cl-ink { stroke-dasharray: 1; stroke-dashoffset: 0; }
@keyframes cl-draw { from { stroke-dashoffset: 1; } }
@media (prefers-reduced-motion: no-preference) {
  .cl-draw { animation: cl-draw 0.45s cubic-bezier(.6,0,.3,1) backwards; }
}
`;

type MarkProps = { className?: string; delay?: number; animate?: boolean };

function drawStyle(delay: number | undefined): CSSProperties | undefined {
  return delay === undefined ? undefined : { animationDelay: `${delay}ms` };
}

/** A hand-drawn tick, as if from a marker. */
export function Tick({ className, delay, animate = false }: MarkProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-6 text-(--tick)", className)}>
      <path d="M4.5 12.8c1.6 1.4 3 3 4.3 4.9C11.4 12.4 15 8.3 19.8 5.2" pathLength={1} stroke="currentColor" strokeWidth={2.4}
        strokeLinecap="round" strokeLinejoin="round" className={cn("cl-ink", animate && "cl-draw")} style={drawStyle(delay)} />
    </svg>
  );
}

/** A loose red-pen ring around a mark or a word. */
export function PenRing({ className, delay, animate = false }: MarkProps) {
  return (
    <svg viewBox="0 0 120 60" fill="none" preserveAspectRatio="none" aria-hidden="true" className={cn("pointer-events-none absolute text-(--margin)", className)}>
      <path d="M86 8C64 1 20 4 8 22c-9 14 10 31 50 32 38 1 58-10 56-26C112 12 88 5 62 6" pathLength={1} stroke="currentColor"
        strokeWidth={2.2} strokeLinecap="round" className={cn("cl-ink", animate && "cl-draw")} style={drawStyle(delay)} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A strip of masking tape that holds a picture onto the page. */
export function Tape({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("absolute z-10 h-7 w-28 bg-(--tape) shadow-sm backdrop-blur-[1px]", className)} />;
}
