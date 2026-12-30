import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlayCircleIcon } from "@hugeicons/core-free-icons";
import { PenRing, Tape } from "./marks";
import { Register } from "./register";

/**
 * Headline beside a small pile of the academy's paper: the register, a lesson and a marked quiz, all on one desk.
 * Scrolling lifts the pile apart, then lays the real dashboard flat onto the page.
 */
export function Hero({ actions }: { actions: ReactNode }) {
  const still = useReducedMotion() ?? false;
  const top = useRef<HTMLElement>(null);
  const board = useRef<HTMLElement>(null);
  const { scrollYProgress: leave } = useScroll({ target: top, offset: ["start start", "end start"] });
  const { scrollYProgress: arrive } = useScroll({ target: board, offset: ["start end", "center center"] });

  const recordY = useTransform(leave, [0, 1], still ? [0, 0] : [0, -120]);
  const recordTurn = useTransform(leave, [0, 1], still ? [0, 0] : [0, 4]);
  const lessonY = useTransform(leave, [0, 1], still ? [0, 0] : [0, -40]);
  const lessonX = useTransform(leave, [0, 1], still ? [0, 0] : [0, -36]);
  const quizY = useTransform(leave, [0, 1], still ? [0, 0] : [0, -220]);
  const quizTurn = useTransform(leave, [0, 1], still ? [5, 5] : [5, 11]);
  const copyY = useTransform(leave, [0, 1], still ? [0, 0] : [0, -50]);
  const boardTilt = useTransform(arrive, [0, 1], still ? [0, 0] : [18, 0]);
  const boardScale = useTransform(arrive, [0, 1], still ? [1, 1] : [0.9, 1]);
  const boardTurn = useTransform(arrive, [0, 1], still ? [-0.6, -0.6] : [-2.5, -0.6]);

  return (
    <>
      <section ref={top} aria-labelledby="home-heading" className="cl-ruled relative flex min-h-svh items-center overflow-hidden">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pt-28 pb-16 sm:px-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] lg:gap-12 lg:pt-24 lg:pb-12 lg:pl-48">
          <motion.div style={{ y: copyY }}>
            <h1 id="home-heading" className="cl-rise font-heading text-[clamp(2.6rem,5.6vw,4.6rem)] leading-[1] font-semibold tracking-[-0.055em] text-balance">
              The classroom and the course, in one app.
            </h1>
            <p className="cl-rise mt-7 max-w-[42ch] text-lg leading-relaxed text-(--ink-soft) [animation-delay:120ms] sm:text-xl">
              Teach lessons, run exams, take attendance and publish results in Edra, for students in your room and students learning from home.
            </p>
            <div className="cl-rise mt-9 flex flex-wrap items-center gap-x-6 gap-y-4 [animation-delay:220ms]">{actions}</div>
          </motion.div>
          <div className="cl-rise relative mx-auto w-full max-w-md pt-10 pb-24 [animation-delay:300ms]">
            <motion.div style={{ y: recordY, rotate: recordTurn }}>
              <Register />
            </motion.div>
            <motion.div style={{ y: lessonY, x: lessonX }} aria-hidden="true"
              className="cl-sheet absolute bottom-0 -left-2 z-10 w-60 -rotate-[4deg] rounded-sm p-4 text-sm shadow-[0_30px_60px_-20px_rgb(0_0_0/0.95)] ring-1 ring-white/10 sm:-left-12">
              <div className="flex items-center gap-2.5">
                <HugeiconsIcon icon={PlayCircleIcon} size={22} strokeWidth={1.5} className="text-(--tick)" />
                <span className="font-medium">Quadratic equations</span>
              </div>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-(--rule)"><div className="h-full w-3/5 rounded-full bg-(--tick)" /></div>
              <p className="mt-2 text-xs text-(--ink-soft)">18 of 30 min</p>
            </motion.div>
            <motion.div style={{ y: quizY, rotate: quizTurn }} aria-hidden="true"
              className="cl-sheet absolute top-0 -right-2 z-10 flex items-center gap-5 rounded-sm px-4 py-3 text-sm shadow-[0_30px_60px_-20px_rgb(0_0_0/0.95)] ring-1 ring-white/10 sm:-right-10">
              <span><span className="block font-medium">Algebra quiz</span><span className="text-(--ink-soft)">Mariam Hassan</span></span>
              <span className="relative px-3.5 py-1.5 font-heading text-lg font-semibold text-(--margin)">18/20<PenRing animate delay={2200} className="inset-0 size-full" /></span>
            </motion.div>
          </div>
        </div>
      </section>

      <section ref={board} aria-label="The Edra dashboard" className="relative z-20 px-4 pt-16 perspective-[1800px] sm:px-8">
        <motion.figure style={{ rotateX: boardTilt, scale: boardScale, rotate: boardTurn }} className="relative z-20 mx-auto max-w-5xl origin-bottom">
          <Tape className="-top-3 left-[8%] -rotate-6" />
          <Tape className="-top-3 right-[8%] rotate-[5deg]" />
          <div className="overflow-hidden rounded-xl bg-black p-1.5 shadow-[0_60px_120px_-50px_rgb(0_0_0/0.95)] ring-1 ring-white/10 sm:p-2">
            <img src="/marketing/shots/web-dashboard.webp" width={2880} height={1800} className="block h-auto w-full rounded-lg"
              alt="Edra’s academy dashboard with attendance and session trends, assignment performance, alerts and students to watch." />
          </div>
        </motion.figure>
      </section>
    </>
  );
}
