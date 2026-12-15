import { HugeiconsIcon } from "@hugeicons/react";
import { AssignmentsIcon, FolderLibraryIcon, StudentsIcon, TeachingIcon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Reveal } from "./reveal";

const milestones = [
  {
    id: "students", icon: StudentsIcon, title: "Add Mariam to the class",
    detail: "Import a roster or invite students with a link. Keep each student’s group, contact details and labels together, even before they create an account.",
    label: "Mariam Hassan", value: "Grade 10 Maths",
  },
  {
    id: "attendance", icon: TeachingIcon, title: "Check her in at the door",
    detail: "Start the session and scan Mariam’s student code or tap her name. See who’s still missing before you close the register.",
    label: "Monday · 9:02 am", value: "Present",
  },
  {
    id: "learning", icon: FolderLibraryIcon, title: "Send the lesson home",
    detail: "Bring the video, worksheet and practice questions into one lesson. Schedule it for after class so Mariam can revisit the parts she found tricky.",
    label: "Quadratic equations", value: "Published",
  },
  {
    id: "assessments", icon: AssignmentsIcon, title: "Return her results",
    detail: "Mark each part of a paper exam or review an online submission. Announce results when you’re ready and keep the marks with her attendance history.",
    label: "Algebra quiz", value: "18 / 20",
  },
];

export function AcademyTour() {
  return (
    <section aria-labelledby="tour-heading" className="mx-auto grid max-w-[70rem] items-start gap-12 px-5 py-20 sm:px-10 sm:py-32 md:grid-cols-[2fr_3fr] lg:gap-24">
      <h2 id="tour-heading" className="font-heading text-[clamp(2.25rem,4.4vw,3.8rem)] leading-[1.07] font-semibold tracking-[-0.05em] md:sticky md:top-32">
        One student.<br /><em className="font-serif text-[1.12em] font-normal text-primary dark:text-emerald-300">A whole term.</em>
      </h2>
      <ol>
        {milestones.map(step => (
          <li key={step.id} id={step.id} className="relative scroll-mt-28 pb-14 pl-14 not-last:before:absolute not-last:before:inset-y-0 not-last:before:left-5 not-last:before:border-l last:pb-0 sm:pl-16">
            <span className="absolute top-0 left-0 grid size-10 place-items-center rounded-full bg-secondary text-primary ring-8 ring-background dark:text-emerald-300">
              <HugeiconsIcon icon={step.icon} size={21} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <Reveal>
              <h3 className="pt-1 font-heading text-xl font-semibold tracking-tight sm:text-2xl">{step.title}</h3>
              <p className="mt-3 text-pretty leading-relaxed text-muted-foreground sm:text-lg">{step.detail}</p>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 px-4 py-3 text-sm font-medium">
                {step.label}<Badge className="bg-primary/10 text-primary dark:text-emerald-300">{step.value}</Badge>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </section>
  );
}
