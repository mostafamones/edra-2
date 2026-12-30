import { HugeiconsIcon } from "@hugeicons/react";
import {
  Building03Icon,
  Globe02Icon,
  Layers01Icon,
} from "@hugeicons/core-free-icons";
import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import type { NavProps } from "../../nav";
import { DashboardStage } from "./dashboard-stage";
import { FeatureStudio } from "./feature-studio";
import { HeroLedger } from "./hero-ledger";
import { MobileShowcase } from "./mobile-showcase";
import { GeminiNav } from "./nav";
import { useSmoothScroll } from "./smooth-scroll";
import { FaqSection, FinalCta, GeminiFooter, UpcomingSection } from "./upcoming-faq";

const teachingModes = [
  {
    icon: Building03Icon,
    title: "In-person classes",
    detail:
      "Scan student codes at the door, log paper exam marks and manage rosters before students create online accounts.",
  },
  {
    icon: Globe02Icon,
    title: "Online courses",
    detail:
      "Schedule lessons with videos, files and practice sets, then grade online assignments and exams in the same workspace.",
  },
  {
    icon: Layers01Icon,
    title: "Hybrid academies",
    detail:
      "Classroom attendance, online lessons and paper or digital marks stay linked to one student record.",
  },
] as const;

function GeminiContent(props: NavProps) {
  useSmoothScroll();
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground dark:bg-[#050505]">
      <GeminiNav {...props} />

      <main>
        {/* Full-screen min-h-svh playful 3D pointer-reactive hero */}
        <HeroLedger {...props} />

        {/* Opposing-tilt real sessions & exam spotlight */}
        <DashboardStage />

        {/* In-person, online and hybrid — playful tactile cards */}
        <section className="border-y border-border bg-[#f4f7f5]/60 py-16 sm:py-20 dark:border-white/[0.08] dark:bg-[#080908]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-5 md:grid-cols-3">
              {teachingModes.map((mode, index) => (
                <motion.div
                  key={mode.title}
                  initial={prefersReducedMotion ? false : { y: 14 }}
                  whileInView={{ y: 0 }}
                  whileHover={
                    prefersReducedMotion
                      ? undefined
                      : { y: -4, rotate: index === 1 ? 0 : index === 0 ? -0.8 : 0.8 }
                  }
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ type: "spring", stiffness: 320, damping: 24 }}
                  className="rounded-2xl border border-border bg-card p-6 dark:border-white/[0.09] dark:bg-[#0c0e0d]"
                >
                  <span className="inline-flex size-11 items-center justify-center rounded-xl bg-primary/12 text-primary dark:bg-emerald-400/14 dark:text-emerald-300">
                    <HugeiconsIcon icon={mode.icon} size={21} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <h2 className="mt-4 font-heading text-lg font-semibold text-foreground">
                    {mode.title}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {mode.detail}
                  </p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Fanned interactive card deck of real product screenshots */}
        <FeatureStudio />

        {/* Playful opposing-tilt real iPhone 17 Pro showcase */}
        <MobileShowcase />

        <UpcomingSection />
        <FaqSection />
        <FinalCta {...props} />
      </main>

      <GeminiFooter {...props} />
    </div>
  );
}

export function GeminiHome(props: NavProps) {
  return (
    <MotionConfig reducedMotion="user">
      <GeminiContent {...props} />
    </MotionConfig>
  );
}
