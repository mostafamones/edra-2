import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AssignmentsIcon,
  FolderLibraryIcon,
  SmartPhone01Icon,
  StudentsIcon,
  TeachingIcon,
} from "@hugeicons/core-free-icons";
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { cn } from "@/lib/utils";

export const MOBILE_SHOTS = {
  staff: "/marketing/shots/app-staff.webp",
  staffStudents: "/marketing/shots/app-staff-students.webp",
  student: "/marketing/shots/app-student.webp",
  studentLessons: "/marketing/shots/app-student-lessons.webp",
  studentWork: "/marketing/shots/app-student-work.webp",
} as const;

const staffScreens = [
  {
    id: "home",
    label: "Home",
    icon: TeachingIcon,
    src: MOBILE_SHOTS.staff,
    alt: "Edra for staff iPhone app home screen showing live sessions, active assessments, staff concerns and today's scheduled classes",
  },
  {
    id: "students",
    label: "Students",
    icon: StudentsIcon,
    src: MOBILE_SHOTS.staffStudents,
    alt: "Edra for staff iPhone app student directory with search by name, phone or student code and filters for grade and group",
  },
] as const;

const studentScreens = [
  {
    id: "home",
    label: "Home",
    icon: StudentsIcon,
    src: MOBILE_SHOTS.student,
    alt: "Edra Student iPhone app home screen showing a continue lesson card, today's class, latest 15 out of 15 result, attendance record and joined academies",
  },
  {
    id: "lessons",
    label: "Lessons",
    icon: FolderLibraryIcon,
    src: MOBILE_SHOTS.studentLessons,
    alt: "Edra Student iPhone app Lessons tab showing active and expired lessons across connected academies",
  },
  {
    id: "work",
    label: "Work",
    icon: AssignmentsIcon,
    src: MOBILE_SHOTS.studentWork,
    alt: "Edra Student iPhone app Work tab listing upcoming assignments and in-person class work by date",
  },
] as const;

type PhoneFrameProps = {
  src: string;
  alt: string;
  tone: "forest" | "obsidian";
};

function PhoneFrame({ src, alt, tone }: PhoneFrameProps) {
  return (
    <div
      className={cn(
        "relative mx-auto w-full max-w-[272px] overflow-hidden rounded-[42px] border-[6px] shadow-[0_36px_90px_-22px_rgba(0,0,0,0.95)]",
        tone === "forest"
          ? "border-[#1d4230] bg-[#060907] ring-1 ring-emerald-300/20"
          : "border-border bg-black dark:border-[#262928] dark:ring-1 dark:ring-white/12",
      )}
    >
      {/* Dynamic Island centered cleanly in the iPhone status-bar gap */}
      <div
        className="pointer-events-none absolute top-[10px] left-1/2 z-10 h-[15px] w-[70px] -translate-x-1/2 rounded-full bg-black ring-1 ring-white/[0.08]"
        aria-hidden="true"
      />

      <div className="aspect-[1206/2622] w-full overflow-hidden bg-black">
        <AnimatePresence mode="wait" initial={false}>
          <motion.img
            key={src}
            src={src}
            alt={alt}
            width={1206}
            height={2622}
            initial={{ opacity: 0.85, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0.85, x: -14 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="block h-full w-full object-cover object-top"
          />
        </AnimatePresence>
      </div>
    </div>
  );
}

export function MobileShowcase() {
  const sectionRef = useRef<HTMLElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const [staffScreenId, setStaffScreenId] = useState<(typeof staffScreens)[number]["id"]>("home");
  const [studentScreenId, setStudentScreenId] = useState<(typeof studentScreens)[number]["id"]>("home");

  const activeStaff = staffScreens.find((s) => s.id === staffScreenId) ?? staffScreens[0];
  const activeStudent = studentScreens.find((s) => s.id === studentScreenId) ?? studentScreens[0];

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start end", "end start"],
  });

  // Lively opposing tilt & float as you scroll through both apps
  const staffPhoneY = useTransform(scrollYProgress, [0, 1], [22, -16]);
  const staffRotate = useTransform(scrollYProgress, [0, 0.5, 1], [-3, -1.2, 1]);
  const studentPhoneY = useTransform(scrollYProgress, [0, 1], [34, -22]);
  const studentRotate = useTransform(scrollYProgress, [0, 0.5, 1], [3, 1.2, -1]);

  return (
    <section
      ref={sectionRef}
      id="mobile"
      className="relative scroll-mt-24 overflow-hidden border-y border-border bg-[#f4f7f5] py-20 sm:py-28 dark:border-white/[0.08] dark:bg-[#070807]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(ellipse_75%_50%_at_50%_0%,rgba(22,128,74,0.14),transparent_72%)] dark:block"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <h2 className="font-heading text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">
              One app for staff. One app for students.
            </h2>
            <p className="mt-3 text-base leading-relaxed text-muted-foreground">
              Take attendance, grade paper exams and send class announcements on one app. Study lessons and check results on the other.
            </p>
          </div>
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-border bg-background px-4 py-1.5 text-sm font-medium text-foreground dark:border-white/[0.12] dark:bg-[#0d0f0e]">
            <HugeiconsIcon icon={SmartPhone01Icon} size={16} strokeWidth={1.5} className="text-primary dark:text-emerald-300" aria-hidden="true" />
            <span>iOS and Android</span>
          </div>
        </div>

        <div className="mt-12 grid gap-8 lg:grid-cols-2">
          {/* Edra for staff */}
          <div
            id="instructors"
            className="flex scroll-mt-24 flex-col justify-between overflow-hidden rounded-3xl border border-emerald-400/20 bg-gradient-to-b from-[#0c2d1d] via-[#071810] to-[#050806] text-white"
          >
            <div className="p-6 pb-4 sm:p-8 sm:pb-6">
              <div className="flex items-center gap-2.5 font-heading text-xl font-semibold">
                <HugeiconsIcon icon={TeachingIcon} size={20} strokeWidth={1.5} className="text-emerald-300" aria-hidden="true" />
                <span>Edra for staff</span>
              </div>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-emerald-100/75">
                Door check-in, paper exam marks and class announcements right from the classroom floor.
              </p>

              <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Edra for staff screens">
                {staffScreens.map((screen) => {
                  const isActive = screen.id === activeStaff.id;
                  return (
                    <button
                      key={screen.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setStaffScreenId(screen.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300",
                        isActive
                          ? "bg-white text-[#061c11]"
                          : "bg-white/10 text-emerald-100 hover:bg-white/18",
                      )}
                    >
                      <HugeiconsIcon icon={screen.icon} size={14} strokeWidth={1.5} aria-hidden="true" />
                      <span>{screen.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <motion.div
              style={prefersReducedMotion ? undefined : { y: staffPhoneY, rotate: staffRotate }}
              whileHover={prefersReducedMotion ? undefined : { rotate: 0, scale: 1.02 }}
              transition={{ type: "spring", stiffness: 280, damping: 24 }}
              className="px-6 pt-3 pb-10 sm:px-10"
            >
              <PhoneFrame src={activeStaff.src} alt={activeStaff.alt} tone="forest" />
            </motion.div>
          </div>

          {/* Edra Student */}
          <div
            id="students-app"
            className="flex scroll-mt-24 flex-col justify-between overflow-hidden rounded-3xl border border-border bg-card dark:border-white/[0.1] dark:bg-gradient-to-b dark:from-[#121413] dark:via-[#0b0c0b] dark:to-[#060706]"
          >
            <div className="p-6 pb-4 sm:p-8 sm:pb-6">
              <div className="flex items-center gap-2.5 font-heading text-xl font-semibold text-foreground">
                <HugeiconsIcon icon={StudentsIcon} size={20} strokeWidth={1.5} className="text-primary dark:text-emerald-300" aria-hidden="true" />
                <span>Edra Student</span>
              </div>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                Join an academy, pick up your next lesson and check upcoming work and announced results.
              </p>

              <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Edra Student screens">
                {studentScreens.map((screen) => {
                  const isActive = screen.id === activeStudent.id;
                  return (
                    <button
                      key={screen.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setStudentScreenId(screen.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground dark:bg-white/[0.08]",
                      )}
                    >
                      <HugeiconsIcon icon={screen.icon} size={14} strokeWidth={1.5} aria-hidden="true" />
                      <span>{screen.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <motion.div
              style={prefersReducedMotion ? undefined : { y: studentPhoneY, rotate: studentRotate }}
              whileHover={prefersReducedMotion ? undefined : { rotate: 0, scale: 1.02 }}
              transition={{ type: "spring", stiffness: 280, damping: 24 }}
              className="px-6 pt-3 pb-10 sm:px-10"
            >
              <PhoneFrame src={activeStudent.src} alt={activeStudent.alt} tone="obsidian" />
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
