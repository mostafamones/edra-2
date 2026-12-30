import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { MarketingFooter } from "./footer";
import { paperStyles } from "./marks";
import { MarketingNav, type NavProps } from "./nav";
import { useSmoothScroll } from "./scroll";

export const headingClass = "font-heading text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.05] font-semibold tracking-[-0.045em]";

/** The main call to action, a green pill that nudges its arrow on hover. */
export function PrimaryLink({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild size="lg" className="group/cta h-12 gap-2 rounded-full bg-(--tick) px-6 text-base text-white hover:bg-(--tick)/90 dark:text-[#050505]">
      <a href={href}>{label}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="transition-transform group-hover/cta:translate-x-1" aria-hidden="true" /></a>
    </Button>
  );
}

/** A marketing page drawn as a page from a teacher's exercise book: paper, grain, the margin rule, header and footer. */
export function MarketingPage({ children, current, ...props }: NavProps & { current?: "pricing"; children: ReactNode }) {
  useSmoothScroll();

  return (
    <div id="top" className="cl-paper relative flex min-h-screen flex-col overflow-x-clip bg-(--paper) text-(--ink) selection:bg-(--margin)/25">
      <style>{paperStyles}</style>
      <span aria-hidden="true" className="cl-grain pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay dark:opacity-[0.07] dark:mix-blend-soft-light" />
      {/* The exercise book’s margin rule runs the length of the page. */}
      <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[calc(max(0rem,50%-36rem)+9.5rem-1px)] z-10 hidden w-0.5 bg-(--margin)/55 lg:block" />
      <MarketingNav {...props} current={current} />
      <main className="flex-1">{children}</main>
      <MarketingFooter isSignedIn={props.isSignedIn} signInHref={props.signInHref} />
    </div>
  );
}
