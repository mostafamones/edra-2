import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";

export function DashboardStage() {
  const stageRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ["start end", "center center"],
  });

  // Playful opposing tilt that straightens gracefully as both real screens enter focus
  const leftRotate = useTransform(scrollYProgress, [0, 1], [-2.8, -0.6]);
  const rightRotate = useTransform(scrollYProgress, [0, 1], [2.8, 0.6]);
  const leftY = useTransform(scrollYProgress, [0, 1], [24, 0]);
  const rightY = useTransform(scrollYProgress, [0, 1], [42, 0]);

  return (
    <section id="attendance" className="relative scroll-mt-24 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <h2 className="font-heading text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
              Start class on time. Review marks right after.
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
            Weekly schedules, today’s live sessions and exam score distributions stay tied to the same student roster.
          </p>
        </div>

        <div ref={stageRef} className="mt-12 grid gap-8 lg:grid-cols-2">
          <motion.figure
            style={prefersReducedMotion ? undefined : { rotate: leftRotate, y: leftY }}
            whileHover={prefersReducedMotion ? undefined : { rotate: 0, scale: 1.015 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            className="group flex flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-[0_28px_70px_-36px_rgba(0,0,0,0.8)] dark:border-white/[0.1] dark:bg-[#0b0c0b]"
          >
            <div className="bg-[#070807] p-2.5 sm:p-3">
              <div className="overflow-hidden rounded-2xl border border-white/[0.08]">
                <img
                  src="/marketing/shots/web-sessions.webp"
                  alt="Edra sessions screen with weekly schedule timeline and Start buttons for today's classes"
                  width={2880}
                  height={1800}
                  className="block aspect-[16/10] h-auto w-full object-cover object-top transition-transform duration-500 motion-safe:group-hover:scale-[1.02]"
                />
              </div>
            </div>
            <figcaption className="border-t border-border p-5 sm:p-6 dark:border-white/[0.08]">
              <h3 className="font-heading text-lg font-semibold text-foreground">
                Schedules and live sessions
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                See recurring and one-off classes across the week, launch today’s session in one tap and scan student codes at the door.
              </p>
            </figcaption>
          </motion.figure>

          <motion.figure
            id="assessments"
            style={prefersReducedMotion ? undefined : { rotate: rightRotate, y: rightY }}
            whileHover={prefersReducedMotion ? undefined : { rotate: 0, scale: 1.015 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            className="group flex scroll-mt-24 flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-[0_28px_70px_-36px_rgba(0,0,0,0.8)] dark:border-white/[0.1] dark:bg-[#0b0c0b]"
          >
            <div className="bg-[#070807] p-2.5 sm:p-3">
              <div className="overflow-hidden rounded-2xl border border-white/[0.08]">
                <img
                  src="/marketing/shots/web-exam.webp"
                  alt="Edra exam results screen showing score distribution chart, class average and top students"
                  width={2880}
                  height={1800}
                  className="block aspect-[16/10] h-auto w-full object-cover object-top transition-transform duration-500 motion-safe:group-hover:scale-[1.02]"
                />
              </div>
            </div>
            <figcaption className="border-t border-border p-5 sm:p-6 dark:border-white/[0.08]">
              <h3 className="font-heading text-lg font-semibold text-foreground">
                Online and paper exam marks
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Grade online submissions or physical papers, reuse questions from your bank and inspect score bands in seconds.
              </p>
            </figcaption>
          </motion.figure>
        </div>
      </div>
    </section>
  );
}
