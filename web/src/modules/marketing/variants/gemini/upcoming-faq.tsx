import { useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MarketingBrand } from "../../brand";
import { future } from "../../catalog";
import type { NavProps } from "../../nav";

const faqs = [
  {
    q: "Do students need accounts before we take attendance?",
    a: "No. Staff can add students to a class and record attendance and marks right away. When students create accounts and join later, their existing record is already in place.",
  },
  {
    q: "Does Edra work for in-person, online and hybrid academies?",
    a: "Yes. You can check students in at the classroom door, release online lessons with videos and files, or combine both in the same academy and student record.",
  },
  {
    q: "How do paper exams work alongside online assignments?",
    a: "You can collect and grade online assignments inside Edra, and record marks from paper exams in the same gradebook, including from the Edra for staff mobile app.",
  },
  {
    q: "Which mobile devices are supported?",
    a: "Both Edra for staff and Edra Student are built for iOS and Android.",
  },
  {
    q: "Are the features marked Soon available today?",
    a: "No. Items marked Soon, including live quiz games, leaderboards and streaks, Student AI, Study buddy, Teacher AI and interactive coding, are planned and not released yet.",
  },
] as const;

export function UpcomingSection() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <section id="soon" className="scroll-mt-24 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <div className="mb-3 flex items-center gap-2.5">
              <Badge variant="outline" className="rounded-full border-dashed px-3 py-0.5 font-medium text-foreground dark:border-emerald-400/35 dark:text-emerald-300">
                Soon
              </Badge>
              <span className="text-sm text-muted-foreground">Planned next, not released yet</span>
            </div>
            <h2 className="font-heading text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
              Coming up next in the studio
            </h2>
          </div>
        </div>

        {/* Playful interactive dashed drafting cards */}
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {future.map((item, index) => {
            const anchorId = item.href.replace(/^\/#/, "");
            return (
              <motion.div
                key={item.title}
                id={anchorId}
                initial={prefersReducedMotion ? false : { y: 14 }}
                whileInView={{ y: 0 }}
                whileHover={
                  prefersReducedMotion
                    ? undefined
                    : { y: -5, rotate: index % 2 === 0 ? -0.9 : 0.9 }
                }
                viewport={{ once: true, amount: 0.25 }}
                transition={{ type: "spring", stiffness: 320, damping: 24 }}
                className="group flex scroll-mt-24 flex-col justify-between rounded-2xl border border-dashed border-border bg-muted/25 p-5 transition-colors hover:border-primary/45 dark:border-white/[0.15] dark:bg-[#090b0a] dark:hover:border-emerald-400/35 dark:hover:bg-[#0c1410]"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex size-10 items-center justify-center rounded-xl border border-dashed border-border bg-background text-primary transition-transform duration-300 motion-safe:group-hover:scale-110 motion-safe:group-hover:-rotate-6 dark:border-white/[0.15] dark:bg-[#050505] dark:text-emerald-300">
                      <HugeiconsIcon icon={item.icon} size={19} strokeWidth={1.5} aria-hidden="true" />
                    </span>
                    <Badge variant="outline" className="rounded-full border-dashed px-2.5 text-[11px] font-normal text-muted-foreground dark:border-white/20">
                      Soon
                    </Badge>
                  </div>
                  <h3 className="mt-4 font-heading text-base font-semibold text-foreground">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {item.detail}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function FaqSection() {
  return (
    <section id="questions" className="scroll-mt-24 border-t border-border py-20 sm:py-24 dark:border-white/[0.08]">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.75fr_1.25fr] lg:items-start">
          <div>
            <h2 className="font-heading text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
              Common questions
            </h2>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              Straight answers on accounts, attendance, grading and what is available right now.
            </p>
            <a
              href="/pricing"
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring dark:text-emerald-300"
            >
              <span>View pricing</span>
              <HugeiconsIcon icon={ArrowRight01Icon} size={15} strokeWidth={1.5} aria-hidden="true" />
            </a>
          </div>

          <Accordion type="single" collapsible defaultValue="faq-0" className="border-t border-border dark:border-white/[0.08]">
            {faqs.map((item, index) => (
              <AccordionItem key={item.q} value={`faq-${index}`} className="border-b border-border dark:border-white/[0.08]">
                <AccordionTrigger className="py-5 text-base font-medium text-foreground hover:no-underline">
                  {item.q}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-sm leading-relaxed text-muted-foreground">
                  {item.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </section>
  );
}

export function FinalCta({ isSignedIn, primaryHref, signInHref }: NavProps) {
  const ctaRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  // Magnetic spring pull on the primary button
  const btnX = useMotionValue(0);
  const btnY = useMotionValue(0);
  const springX = useSpring(btnX, { stiffness: 260, damping: 20 });
  const springY = useSpring(btnY, { stiffness: 260, damping: 20 });

  const { scrollYProgress } = useScroll({
    target: ctaRef,
    offset: ["start end", "end start"],
  });
  const gridY = useTransform(scrollYProgress, [0, 1], [-18, 18]);

  const handleButtonMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const dx = (event.clientX - (rect.left + rect.width / 2)) * 0.22;
    const dy = (event.clientY - (rect.top + rect.height / 2)) * 0.22;
    btnX.set(dx);
    btnY.set(dy);
  };

  const resetButton = () => {
    btnX.set(0);
    btnY.set(0);
  };

  return (
    <section className="py-12 sm:py-16">
      <div ref={ctaRef} className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-[2rem] border border-emerald-400/20 bg-gradient-to-br from-[#0d3321] via-[#071810] to-[#050806] px-6 py-14 text-white sm:px-12 sm:py-16">
          <motion.div
            aria-hidden="true"
            style={{
              y: prefersReducedMotion ? 0 : gridY,
              backgroundImage: "radial-gradient(circle, white 1px, transparent 1px)",
              backgroundSize: "26px 26px",
            }}
            className="pointer-events-none absolute -inset-y-10 inset-x-0 opacity-[0.14]"
          />

          <div className="relative flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-end">
            <div className="max-w-xl">
              <h2 className="font-heading text-3xl font-semibold tracking-[-0.035em] text-white sm:text-5xl sm:leading-[1.05]">
                Ready for your next class?
              </h2>
              <p className="mt-3 text-base leading-relaxed text-emerald-100/80">
                Add your classes, build your roster and record attendance and marks from day one.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <motion.div
                onPointerMove={handleButtonMove}
                onPointerLeave={resetButton}
                style={prefersReducedMotion ? undefined : { x: springX, y: springY }}
              >
                <Button
                  asChild
                  size="lg"
                  className="h-11 gap-2 rounded-full bg-white px-6 text-[#061c11] hover:bg-emerald-50"
                >
                  <a href={primaryHref}>
                    <span>{primaryLabel}</span>
                    <HugeiconsIcon icon={ArrowRight01Icon} size={17} strokeWidth={1.5} aria-hidden="true" />
                  </a>
                </Button>
              </motion.div>
              <Button
                asChild
                size="lg"
                variant="ghost"
                className="h-11 rounded-full border border-white/20 px-6 text-white hover:bg-white/10 hover:text-white"
              >
                <a href={isSignedIn ? "/pricing" : signInHref}>
                  {isSignedIn ? "See pricing" : "Sign in"}
                </a>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function GeminiFooter({ isSignedIn, primaryHref, signInHref }: NavProps) {
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  return (
    <footer className="border-t border-border bg-background pt-12 pb-28 dark:border-white/[0.08] dark:bg-[#050505]">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <MarketingBrand />
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">
              Classes, student records, door attendance, lessons and grading for in-person, online and hybrid academies.
            </p>
          </div>

          <div>
            <p className="font-heading text-sm font-semibold text-foreground">Product</p>
            <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
              <li><a href="#students" className="hover:text-foreground">Features</a></li>
              <li><a href="#mobile" className="hover:text-foreground">Mobile apps</a></li>
              <li><a href="#soon" className="hover:text-foreground">Coming soon</a></li>
              <li><a href="/pricing" className="hover:text-foreground">Pricing</a></li>
            </ul>
          </div>

          <div>
            <p className="font-heading text-sm font-semibold text-foreground">Apps</p>
            <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
              <li><a href="#instructors" className="hover:text-foreground">Edra for staff</a></li>
              <li><a href="#students-app" className="hover:text-foreground">Edra Student</a></li>
              <li><a href="#questions" className="hover:text-foreground">Common questions</a></li>
            </ul>
          </div>

          <div>
            <p className="font-heading text-sm font-semibold text-foreground">Account</p>
            <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
              <li><a href={primaryHref} className="hover:text-foreground">{primaryLabel}</a></li>
              {!isSignedIn && (
                <li><a href={signInHref} className="hover:text-foreground">Sign in</a></li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col justify-between gap-2 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center dark:border-white/[0.08]">
          <p>© 2026 Edra</p>
          <p>Web, iOS and Android</p>
        </div>
      </div>
    </footer>
  );
}
