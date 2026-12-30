import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  AssignmentsIcon,
  Calendar03Icon,
  FolderLibraryIcon,
  StudentsIcon,
  TeachingIcon,
} from "@hugeicons/core-free-icons";
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { NavProps } from "../../nav";

const heroViews = [
  {
    id: "dashboard",
    label: "Overview",
    icon: FolderLibraryIcon,
    src: "/marketing/shots/web-dashboard.webp",
    alt: "Edra home dashboard showing attendance trends, active students, assignment average and lesson alerts",
  },
  {
    id: "students",
    label: "Students",
    icon: StudentsIcon,
    src: "/marketing/shots/web-students.webp",
    alt: "Edra student directory with student codes, phone numbers, levels, groups and standing",
  },
  {
    id: "sessions",
    label: "Sessions",
    icon: TeachingIcon,
    src: "/marketing/shots/web-sessions.webp",
    alt: "Edra weekly class schedule timeline and today's sessions with Start buttons",
  },
  {
    id: "calendar",
    label: "Calendar",
    icon: Calendar03Icon,
    src: "/marketing/shots/web-calendar.webp",
    alt: "Edra monthly calendar of recurring classes and exam windows",
  },
  {
    id: "exam",
    label: "Exams",
    icon: AssignmentsIcon,
    src: "/marketing/shots/web-exam.webp",
    alt: "Edra exam results view showing score distribution, class average and top students",
  },
] as const;

export function HeroLedger({ isSignedIn, primaryHref }: NavProps) {
  const heroRef = useRef<HTMLElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const [activeId, setActiveId] = useState<(typeof heroViews)[number]["id"]>("dashboard");
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  const active = heroViews.find((view) => view.id === activeId) ?? heroViews[0];

  // Pointer-reactive stage tilt & ambient emerald cursor glow
  const pointerX = useMotionValue(0.5);
  const pointerY = useMotionValue(0.35);
  const smoothX = useSpring(pointerX, { stiffness: 120, damping: 24, mass: 0.6 });
  const smoothY = useSpring(pointerY, { stiffness: 120, damping: 24, mass: 0.6 });

  const stageRotateY = useTransform(smoothX, [0, 1], [-4.5, 4.5]);
  const stageRotateX = useTransform(smoothY, [0, 1], [3.5, -3.5]);
  const leftPhoneX = useTransform(smoothX, [0, 1], [-14, 14]);
  const rightPhoneX = useTransform(smoothX, [0, 1], [16, -16]);
  const glowLeft = useTransform(smoothX, [0, 1], ["20%", "80%"]);
  const glowTop = useTransform(smoothY, [0, 1], ["12%", "62%"]);
  const spotlightBg = useMotionTemplate`radial-gradient(620px circle at ${glowLeft} ${glowTop}, oklch(0.52 0.16 150 / 0.2), transparent 68%)`;

  // Subtle scroll exit parallax as you leave the first screen
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });
  const phonesScrollY = useTransform(scrollYProgress, [0, 1], [0, -48]);
  const desktopScrollY = useTransform(scrollYProgress, [0, 1], [0, 28]);

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    if (prefersReducedMotion || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerX.set((event.clientX - rect.left) / rect.width);
    pointerY.set((event.clientY - rect.top) / rect.height);
  };

  const handlePointerLeave = () => {
    pointerX.set(0.5);
    pointerY.set(0.35);
  };

  return (
    <section
      ref={heroRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative flex min-h-svh flex-col justify-center overflow-x-clip border-b border-border bg-gradient-to-b from-[#f4f7f5] via-background to-background pt-[76px] pb-6 sm:pt-[78px] sm:pb-8 dark:border-white/[0.08] dark:from-[#070f0a] dark:via-[#050505] dark:to-[#050505]"
    >
      {/* Tactile dot-matrix backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.4] dark:opacity-[0.28]"
        style={{
          backgroundImage:
            "radial-gradient(circle, currentColor 1px, transparent 1px)",
          backgroundSize: "28px 28px",
          maskImage: "radial-gradient(ellipse 80% 70% at 50% 36%, black 20%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 80% 70% at 50% 36%, black 20%, transparent 100%)",
        }}
      />

      {/* Pointer-reactive emerald studio spotlight */}
      <motion.div
        aria-hidden="true"
        style={
          prefersReducedMotion
            ? {
                backgroundImage:
                  "radial-gradient(620px circle at 50% 32%, oklch(0.52 0.16 150 / 0.18), transparent 68%)",
              }
            : { backgroundImage: spotlightBg }
        }
        className="pointer-events-none absolute inset-0 hidden dark:block"
      />

      <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center px-4 sm:px-6 lg:px-8">
        {/* Bold centered editorial lead — tuned to fit cleanly in one viewport */}
        <div className="mx-auto max-w-3xl text-center">
          <h1 className="font-heading text-3xl font-semibold tracking-[-0.045em] text-foreground sm:text-5xl lg:text-[3.25rem] lg:leading-[1.03]">
            Every class, lesson and mark in one place
          </h1>
          <p className="mx-auto mt-2.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Run in-person, online and hybrid academies from one student record, even before students create accounts.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <motion.div whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }} whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}>
              <Button asChild className="h-10 gap-2 rounded-full px-5 text-sm font-semibold">
                <a href={primaryHref}>
                  <span>{primaryLabel}</span>
                  <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
                </a>
              </Button>
            </motion.div>
            <Button
              asChild
              variant="outline"
              className="h-10 rounded-full px-5 text-sm dark:border-white/15 dark:bg-white/[0.04] dark:hover:bg-white/[0.09]"
            >
              <a href="/pricing">Pricing</a>
            </Button>
          </div>
        </div>

        {/* Interactive screen pills above the 3D showcase */}
        <div className="mt-4 flex justify-center">
          <div
            role="tablist"
            aria-label="Preview Edra web screens"
            className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full border border-border bg-card/85 p-1 backdrop-blur-md dark:border-white/[0.1] dark:bg-[#0c0e0d]/90"
          >
            {heroViews.map((view) => {
              const isActive = view.id === active.id;
              return (
                <button
                  key={view.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`hero-panel-${view.id}`}
                  onClick={() => setActiveId(view.id)}
                  className={cn(
                    "relative inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    isActive ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="gemini-hero-pill"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                      className="absolute inset-0 rounded-full bg-primary"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <HugeiconsIcon icon={view.icon} size={13} strokeWidth={1.5} aria-hidden="true" />
                    <span>{view.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Playful pointer-reactive 3D stage sized to fit inside one screen */}
        <div className="relative mx-auto mt-3.5 w-full max-w-[840px] [perspective:1400px]">
          <motion.div
            id={`hero-panel-${active.id}`}
            role="tabpanel"
            style={
              prefersReducedMotion
                ? undefined
                : {
                    rotateX: stageRotateX,
                    rotateY: stageRotateY,
                    y: desktopScrollY,
                    transformStyle: "preserve-3d",
                  }
            }
            className="relative mx-auto w-full max-w-[550px] overflow-hidden rounded-2xl border border-border bg-[#080908] p-1.5 shadow-[0_36px_96px_-30px_rgba(0,0,0,0.9)] sm:p-2 xl:max-w-[590px] dark:border-white/[0.12]"
          >
            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0d0c]">
              <AnimatePresence mode="wait" initial={false}>
                <motion.img
                  key={active.id}
                  src={active.src}
                  alt={active.alt}
                  width={2880}
                  height={1800}
                  initial={{ opacity: 0.8, scale: 0.988 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0.8, scale: 1.01 }}
                  transition={{ type: "spring", stiffness: 320, damping: 28 }}
                  className="block h-full w-full object-cover object-top"
                />
              </AnimatePresence>
            </div>
          </motion.div>

          {/* Left floating real staff iPhone */}
          <motion.a
            href="#instructors"
            aria-label="See Edra for staff mobile app"
            style={
              prefersReducedMotion
                ? undefined
                : { x: leftPhoneX, y: phonesScrollY }
            }
            whileHover={prefersReducedMotion ? undefined : { rotate: 0, scale: 1.05, y: -6 }}
            transition={{ type: "spring", stiffness: 340, damping: 24 }}
            className="absolute bottom-0 left-0 hidden w-[124px] -rotate-6 overflow-hidden rounded-[22px] border-[4px] border-[#1f4231] bg-black shadow-[0_28px_60px_-14px_rgba(0,0,0,0.95)] ring-1 ring-emerald-300/20 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:block xl:w-[136px]"
          >
            <img
              src="/marketing/shots/app-staff.webp"
              alt="Edra for staff iPhone app showing live sessions, assessments and today's classes"
              width={1206}
              height={2622}
              className="block aspect-[1206/2622] h-auto w-full object-cover object-top"
            />
          </motion.a>

          {/* Right floating real student iPhone */}
          <motion.a
            href="#students-app"
            aria-label="See Edra Student mobile app"
            style={
              prefersReducedMotion
                ? undefined
                : { x: rightPhoneX, y: phonesScrollY }
            }
            whileHover={prefersReducedMotion ? undefined : { rotate: 0, scale: 1.05, y: -6 }}
            transition={{ type: "spring", stiffness: 340, damping: 24 }}
            className="absolute right-0 bottom-0 hidden w-[124px] rotate-6 overflow-hidden rounded-[22px] border-[4px] border-[#262928] bg-black shadow-[0_28px_60px_-14px_rgba(0,0,0,0.95)] ring-1 ring-white/15 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:block xl:w-[136px]"
          >
            <img
              src="/marketing/shots/app-student.webp"
              alt="Edra Student iPhone app showing continue lesson, today's class and 15 out of 15 results"
              width={1206}
              height={2622}
              className="block aspect-[1206/2622] h-auto w-full object-cover object-top"
            />
          </motion.a>
        </div>
      </div>
    </section>
  );
}
