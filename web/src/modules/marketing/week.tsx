import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { File02Icon, PlayCircleIcon, Task01Icon } from "@hugeicons/core-free-icons";
import { PenRing, Tape, Tick } from "./marks";

type Day = { id: string; when: string; time: string; title: string; detail: string; shot?: { src: string; alt: string }; slip: ReactNode };

const days: Day[] = [
  {
    id: "attendance", when: "Mon", time: "8:55", title: "Doors open",
    detail: "Students scan their code at the door and the register fills itself, so you know who’s missing before class starts.",
    shot: { src: "/marketing/shots/web-sessions.webp", alt: "Edra’s sessions page with today’s classes on a timeline and a Start button for each session." },
    slip: (
      <>
        <div className="flex items-center justify-between gap-6"><span>Mariam Hassan</span><span className="flex items-center gap-1 text-(--tick)"><Tick className="size-5" />8:57</span></div>
        <div className="mt-2 flex items-center justify-between gap-6 text-(--ink-soft)"><span>Still missing</span><span>Omar Farid</span></div>
      </>
    ),
  },
  {
    id: "schedule", when: "Mon", time: "9:00", title: "Class starts",
    detail: "Weekly classes and one-off sessions share one calendar, whether students are in the room, online or both.",
    shot: { src: "/marketing/shots/web-calendar.webp", alt: "Edra’s month calendar filled with classes and exams." },
    slip: (
      <>
        {[["Grade 10 Maths", "Mon, Wed", "Room 2"], ["Physics revision", "Sat only", "Online"]].map(([name, when, place]) => (
          <div key={name} className="grid grid-cols-[1fr_auto_4rem] gap-3 border-b border-(--rule) py-1.5 last:border-0">
            <span className="font-medium">{name}</span><span className="text-(--ink-soft)">{when}</span><span className="text-right text-(--ink-soft)">{place}</span>
          </div>
        ))}
      </>
    ),
  },
  {
    id: "learning", when: "Mon", time: "16:00", title: "The lesson goes home",
    detail: "Build a lesson from the class video, worksheets and practice questions, then release it. Students learn at their own pace and you can see how far each one got.",
    slip: (
      <>
        <p className="font-medium">Quadratic equations</p>
        <ul className="mt-2 space-y-1.5 text-(--ink-soft)">
          {([[PlayCircleIcon, "Class recording, 42 min"], [File02Icon, "Worksheet.pdf"], [Task01Icon, "Practice, 10 questions"]] as const).map(([icon, label]) => (
            <li key={label} className="flex items-center gap-2"><HugeiconsIcon icon={icon} size={17} strokeWidth={1.5} aria-hidden="true" />{label}</li>
          ))}
        </ul>
      </>
    ),
  },
  {
    id: "assessments", when: "Thu", time: "10:00", title: "Quiz day",
    detail: "Write questions once in your question bank and reuse them in any exam. Students sit it online, or on paper and you enter their answers. Edra marks both.",
    shot: { src: "/marketing/shots/web-exam.webp", alt: "An Edra exam page with the score distribution, average mark and top students." },
    slip: (
      <div className="flex items-start justify-between gap-8">
        <div><p className="font-medium">Algebra quiz</p><p className="text-(--ink-soft)">Mariam Hassan</p></div>
        <span className="relative px-4 py-2 font-heading text-xl font-semibold text-(--margin)">18/20<PenRing className="inset-0 size-full" /></span>
      </div>
    ),
  },
  {
    id: "students", when: "Sun", time: "18:00", title: "Results go out",
    detail: "Release marks when you’re ready. Attendance, lessons and every result build one record for each student, even if they change groups.",
    shot: { src: "/marketing/shots/web-students.webp", alt: "Edra’s student directory with levels, groups and standing for each student." },
    slip: (
      <>
        <p className="font-medium">Mariam Hassan</p>
        <div className="mt-2 grid grid-cols-2 gap-6 text-(--ink-soft)">
          <span>Attendance<b className="block font-heading text-lg text-(--ink)">96%</b></span>
          <span>Average<b className="block font-heading text-lg text-(--ink)">88%</b></span>
        </div>
      </>
    ),
  },
];

/** One day of the week: a screenshot taped into the book, with a paper slip that slides over it as you scroll. */
function Entry({ day, index }: { day: Day; index: number }) {
  const ref = useRef<HTMLLIElement>(null);
  const still = useReducedMotion() ?? false;
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const lean = index % 2 ? 1 : -1;
  const shotY = useTransform(scrollYProgress, [0, 1], still ? [0, 0] : [40, -40]);
  const shotTilt = useTransform(scrollYProgress, [0, 0.5], still ? [lean * 0.6, lean * 0.6] : [lean * 2.4, lean * 0.6]);
  const slipY = useTransform(scrollYProgress, [0, 1], still ? [0, 0] : [90, -70]);
  const slipTilt = useTransform(scrollYProgress, [0, 0.55], still ? [-lean, -lean] : [-lean * 5, -lean]);

  return (
    <li ref={ref} id={day.id} className="grid scroll-mt-24 gap-x-10 border-t border-(--rule) py-14 lg:grid-cols-[7.5rem_minmax(0,0.85fr)_minmax(0,1.15fr)] lg:py-20">
      <p className="mb-3 flex items-baseline gap-2 text-(--margin) lg:mb-0 lg:block lg:pr-6 lg:text-right">
        <span className="font-heading text-2xl font-semibold tracking-tight lg:block">{day.when}</span>
        <span className="tabular-nums">{day.time}</span>
      </p>
      <div className="lg:sticky lg:top-28 lg:self-start">
        <h3 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{day.title}</h3>
        <p className="mt-3 max-w-[44ch] text-pretty text-(--ink-soft) sm:text-lg">{day.detail}</p>
      </div>
      <div className="mt-8 lg:mt-0">
        {day.shot && (
          <motion.figure style={{ y: shotY, rotate: shotTilt }} className="relative">
            <Tape className={lean < 0 ? "-top-3 left-8 -rotate-6" : "-top-3 right-8 rotate-6"} />
            <div className="overflow-hidden rounded-lg bg-black p-1 shadow-[0_40px_80px_-40px_rgb(0_0_0/0.9)] ring-1 ring-white/10">
              <img src={day.shot.src} alt={day.shot.alt} width={2880} height={1800} loading="lazy" className="block h-auto w-full rounded-md" />
            </div>
          </motion.figure>
        )}
        <motion.div style={{ y: day.shot ? slipY : 0, rotate: slipTilt }}
          className={`cl-sheet relative z-10 w-fit max-w-sm min-w-64 rounded-sm p-4 text-sm shadow-[0_24px_50px_-20px_rgb(0_0_0/0.85)] ring-1 ring-black/5 dark:ring-white/10 ${day.shot ? "-mt-16 ml-auto sm:-mr-6" : "mt-2"}`}>
          {day.slip}
        </motion.div>
      </div>
    </li>
  );
}

/** A week at the academy, written down the page with the day and time in the margin. */
export function Week() {
  return (
    <section id="week" aria-labelledby="week-heading" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <h2 id="week-heading" className="font-heading text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.05] font-semibold tracking-[-0.045em] lg:pl-40">A week in Edra</h2>
      </div>
      <ol className="mx-auto mt-12 max-w-6xl px-4 sm:px-8">
        {days.map((day, index) => <Entry key={day.id} day={day} index={index} />)}
      </ol>
    </section>
  );
}
