import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { features } from "../../catalog";

type FeatureKey =
  | "Student records"
  | "Live attendance"
  | "Lessons"
  | "Assignments & exams"
  | "Class schedules"
  | "Question bank";

type DeckCard = {
  key: FeatureKey;
  anchorId?: string;
  src: string;
  alt: string;
  screenLabel: string;
  note: string;
};

const deckCards: DeckCard[] = [
  {
    key: "Student records",
    anchorId: "students",
    src: "/marketing/shots/web-students.webp",
    alt: "Edra student directory showing student codes, contact numbers, levels, groups and academic standing",
    screenLabel: "Students",
    note: "Add students and log attendance or marks on day one, before they create accounts.",
  },
  {
    key: "Live attendance",
    src: "/marketing/shots/web-sessions.webp",
    alt: "Edra sessions view showing weekly class schedule timeline and today's sessions with Start buttons",
    screenLabel: "Sessions",
    note: "Start a live session and scan student codes at the door with every check-in saved.",
  },
  {
    key: "Lessons",
    anchorId: "learning",
    src: "/marketing/shots/web-dashboard.webp",
    alt: "Edra home dashboard showing unpublished lesson alerts alongside attendance and assignment performance",
    screenLabel: "Lessons and overview",
    note: "Pack videos, files and practice into lessons and schedule when they release.",
  },
  {
    key: "Assignments & exams",
    src: "/marketing/shots/web-exam.webp",
    alt: "Edra exam results screen showing score distribution, class average and top students",
    screenLabel: "Assessments",
    note: "Grade online submissions or paper scripts and keep every mark in one gradebook.",
  },
  {
    key: "Class schedules",
    src: "/marketing/shots/web-calendar.webp",
    alt: "Edra monthly calendar displaying recurring classes, practice sets and exam dates",
    screenLabel: "Calendar",
    note: "Mix weekly recurring groups with one-off revision sessions and exam windows.",
  },
  {
    key: "Question bank",
    src: "/marketing/shots/web-exam.webp",
    alt: "Edra exam detail built from reusable question sheets showing total marks and score breakdown",
    screenLabel: "Question sheets",
    note: "Build questions once and pull them into new exams whenever the term rolls around.",
  },
];

export function FeatureStudio() {
  const [activeIndex, setActiveIndex] = useState(0);
  const prefersReducedMotion = useReducedMotion();

  const activeCard = deckCards[activeIndex] ?? deckCards[0];
  const nextIndex = (activeIndex + 1) % deckCards.length;
  const thirdIndex = (activeIndex + 2) % deckCards.length;

  return (
    <section id="students" className="scroll-mt-24 py-20 sm:py-28">
      <div id="learning" className="mx-auto max-w-6xl scroll-mt-24 px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <h2 className="font-heading text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
              Flip through the whole academy workspace
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
            Pick a workflow or tap the cards peeking behind the deck to pull the next real screen to the front.
          </p>
        </div>

        {/* Playful tactile selector pills — all 6 features visible in SSR & DOM */}
        <div
          role="tablist"
          aria-label="Core Edra workflows"
          className="mt-8 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {features.map((entry, index) => {
            const isActive = index === activeIndex;
            return (
              <motion.button
                key={entry.title}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveIndex(index)}
                whileHover={prefersReducedMotion ? undefined : { y: -2 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.99 }}
                className={cn(
                  "group relative flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  isActive
                    ? "border-primary/50 bg-primary/[0.08] dark:border-emerald-400/35 dark:bg-[#0e1b14]"
                    : "border-border bg-card hover:bg-muted/50 dark:border-white/[0.08] dark:bg-[#0a0b0a] dark:hover:border-white/[0.16]",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground group-hover:text-foreground dark:bg-white/[0.06]",
                  )}
                  aria-hidden="true"
                >
                  <HugeiconsIcon icon={entry.icon} size={18} strokeWidth={1.5} />
                </span>
                <span className="min-w-0">
                  <span className="block font-heading text-sm font-semibold text-foreground">
                    {entry.title}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {entry.detail}
                  </span>
                </span>
              </motion.button>
            );
          })}
        </div>

        {/* Playful fanned card deck of real screenshots — click peeking cards to shuffle! */}
        <div className="relative mx-auto mt-10 max-w-4xl pt-4 pb-6">
          {/* Third card peeking left */}
          <motion.button
            type="button"
            onClick={() => setActiveIndex(thirdIndex)}
            aria-label={`Show ${deckCards[thirdIndex].key}`}
            animate={
              prefersReducedMotion
                ? undefined
                : { rotate: -3.2, x: -24, y: 14, scale: 0.94 }
            }
            whileHover={prefersReducedMotion ? undefined : { rotate: -4.2, x: -34 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            className="absolute inset-x-4 top-4 hidden overflow-hidden rounded-2xl border border-white/[0.08] bg-[#090a09] opacity-45 shadow-2xl focus-visible:outline-2 focus-visible:outline-ring md:block"
          >
            <img
              src={deckCards[thirdIndex].src}
              alt=""
              width={2880}
              height={1800}
              className="block aspect-[16/10] h-auto w-full object-cover object-top"
            />
          </motion.button>

          {/* Second card peeking right */}
          <motion.button
            type="button"
            onClick={() => setActiveIndex(nextIndex)}
            aria-label={`Show ${deckCards[nextIndex].key}`}
            animate={
              prefersReducedMotion
                ? undefined
                : { rotate: 2.8, x: 24, y: 10, scale: 0.965 }
            }
            whileHover={prefersReducedMotion ? undefined : { rotate: 4, x: 36 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
            className="absolute inset-x-4 top-4 hidden overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0b0d0c] opacity-65 shadow-2xl focus-visible:outline-2 focus-visible:outline-ring md:block"
          >
            <img
              src={deckCards[nextIndex].src}
              alt=""
              width={2880}
              height={1800}
              className="block aspect-[16/10] h-auto w-full object-cover object-top"
            />
          </motion.button>

          {/* Front active card */}
          <motion.div
            key={activeCard.key}
            role="tabpanel"
            initial={prefersReducedMotion ? false : { y: 10, scale: 0.985, rotate: -0.8 }}
            animate={{ y: 0, scale: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            className="relative z-10 overflow-hidden rounded-3xl border border-border bg-card shadow-[0_36px_90px_-30px_rgba(0,0,0,0.92)] dark:border-white/[0.13] dark:bg-[#0b0d0c]"
          >
            <div className="bg-[#070807] p-2 sm:p-3">
              <div className="overflow-hidden rounded-2xl border border-white/[0.08]">
                <img
                  src={activeCard.src}
                  alt={activeCard.alt}
                  width={2880}
                  height={1800}
                  className="block aspect-[16/10] h-auto w-full object-cover object-top"
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:px-6 dark:border-white/[0.08]">
              <div>
                <p className="font-heading text-base font-semibold text-foreground">
                  {activeCard.key}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{activeCard.note}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveIndex(nextIndex)}
                className="shrink-0 rounded-full border border-border bg-muted/60 px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.12] dark:bg-white/[0.06] dark:hover:bg-white/[0.12]"
              >
                Next screen
              </button>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
