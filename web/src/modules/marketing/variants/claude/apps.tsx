import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { Megaphone01Icon, PlayCircleIcon } from "@hugeicons/core-free-icons";
import { mobile } from "../../catalog";
import { Tick } from "./marks";

/** A phone frame. With `shot` it shows a real app screenshot; otherwise it draws the screen from `children`. */
function Phone({ title, status, shot, y, children }: { title: string; status: string; shot?: { src: string; alt: string }; y: MotionValue<number>; children: ReactNode }) {
  return (
    <motion.div style={{ y }} className="mx-auto w-60 rounded-[2.4rem] bg-black p-2 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)] ring-1 ring-white/12 sm:w-64">
      {shot
        ? <img src={shot.src} alt={shot.alt} width={1206} height={2622} loading="lazy" className="block aspect-[1206/2622] w-full rounded-[1.95rem] object-cover" />
        : (
          <div aria-hidden="true" className="cl-screen aspect-[1206/2622] overflow-hidden rounded-[1.95rem] bg-(--sheet) px-4 pt-3 text-[13px]">
            <div className="mx-auto mb-4 h-5 w-20 rounded-full bg-black" />
            <div className="mb-3 flex items-baseline justify-between"><span className="font-heading text-base font-semibold">{title}</span><span className="text-xs text-(--tick)">{status}</span></div>
            {children}
          </div>
        )}
    </motion.div>
  );
}

/** Real iPhone screenshots, when captured. Leave a value undefined to fall back to the drawn screen. */
const shots: { staff?: { src: string; alt: string }; student?: { src: string; alt: string } } = {
  staff: { src: "/marketing/shots/app-staff.webp", alt: "Edra for staff on iPhone: today’s classes, live sessions, assessments and concerns." },
  student: { src: "/marketing/shots/app-student.webp", alt: "Edra Student on iPhone: the next lesson to continue, today’s class, latest result and attendance." },
};

const rows = "divide-y divide-(--rule) rounded-xl bg-(--paper) px-3 ring-1 ring-(--rule)";

/** The two companion apps, staff and student, shown side by side. */
export function Apps() {
  const [staff, student] = mobile;
  const ref = useRef<HTMLElement>(null);
  const still = useReducedMotion() ?? false;
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const rise = useTransform(scrollYProgress, [0, 1], still ? [0, 0] : [70, -70]);
  const sink = useTransform(scrollYProgress, [0, 1], still ? [0, 0] : [-30, 50]);
  return (
    <section ref={ref} id="apps" aria-labelledby="apps-heading" className="scroll-mt-20 border-y border-(--rule) bg-linear-to-b from-white/[0.02] via-transparent to-white/[0.015] py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <h2 id="apps-heading" className="font-heading text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.05] font-semibold tracking-[-0.045em] lg:pl-40">Two apps, one academy</h2>
        <div className="mt-14 grid gap-16 md:grid-cols-2 lg:pl-40">
          <div id="instructors" className="scroll-mt-24">
            <Phone title="Grade 10 Maths" status="Live" shot={shots.staff} y={rise}>
              <div className={rows}>
                {["Mariam Hassan", "Adam Youssef", "Laila Mostafa"].map(name => (
                  <div key={name} className="flex items-center justify-between py-2.5">{name}<Tick className="size-5" /></div>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-2 rounded-xl bg-(--paper) px-3 py-2.5 ring-1 ring-(--rule)">
                <HugeiconsIcon icon={Megaphone01Icon} size={16} strokeWidth={1.5} className="text-(--ink-soft)" aria-hidden="true" />Quiz moved to Thursday
              </div>
            </Phone>
            <h3 className="mt-8 font-heading text-xl font-semibold tracking-tight">{staff.title}</h3>
            <p className="mt-2 max-w-[38ch] text-(--ink-soft)">{staff.detail}</p>
          </div>
          <div id="students-app" className="scroll-mt-24">
            <Phone title="Hi, Mariam" status="This week" shot={shots.student} y={sink}>
              <div className="flex items-center gap-2.5 rounded-xl bg-(--paper) p-3 ring-1 ring-(--rule)">
                <HugeiconsIcon icon={PlayCircleIcon} size={22} strokeWidth={1.5} className="text-(--tick)" aria-hidden="true" />
                <span><span className="block font-medium">Quadratic equations</span><span className="text-xs text-(--ink-soft)">Continue lesson</span></span>
              </div>
              <div className={`mt-3 ${rows}`}>
                {[["Algebra quiz", "18/20"], ["Geometry homework", "9/10"]].map(([name, mark]) => (
                  <div key={name} className="flex items-center justify-between py-2.5">{name}<span className="font-medium text-(--margin)">{mark}</span></div>
                ))}
              </div>
            </Phone>
            <h3 className="mt-8 font-heading text-xl font-semibold tracking-tight">{student.title}</h3>
            <p className="mt-2 max-w-[38ch] text-(--ink-soft)">{student.detail}</p>
          </div>
        </div>
        <p className="mt-12 text-(--ink-soft) lg:pl-40">Both apps work on iPhone and Android.</p>
      </div>
    </section>
  );
}
