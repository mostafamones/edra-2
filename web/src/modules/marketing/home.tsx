import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Apps } from "./apps";
import { Hero } from "./hero";
import type { NavProps } from "./nav";
import { headingClass, MarketingPage, PrimaryLink } from "./page";
import { Soon } from "./soon";
import { Week } from "./week";

const questions = [
  { question: "Is Edra a learning platform or a way to run my academy?", answer: "Both. Lessons, exams and results live in Edra, and so do your classes, attendance and student records." },
  { question: "Can I teach in person and online in the same academy?", answer: "Yes. Classroom, online and hybrid students all keep their attendance and results on the same student record." },
  { question: "Can I add students before they have an account?", answer: "Yes. Add or import students, then record attendance and marks before they join online." },
  { question: "Which app do I need?", answer: "Staff use Edra for staff to run sessions, grade paper exams and post announcements. Students use Edra Student to join, study lessons and see results. Both are on iOS and Android." },
  { question: "What does “Soon” mean?", answer: "It’s planned but not available yet." },
];

/** Edra's landing page: the classroom and the course, written into one exercise book. */
export function MarketingHome(props: NavProps) {
  const { isSignedIn, primaryHref } = props;
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  return (
    <MarketingPage {...props}>
      <Hero actions={<>
        <PrimaryLink href={primaryHref} label={primaryLabel} />
        <a href="#week" className="font-medium underline decoration-(--margin) decoration-2 underline-offset-[6px] hover:decoration-(--ink)">See a week in Edra</a>
      </>} />

      <Week />
      <Apps />
      <Soon />

      <section id="questions" aria-labelledby="questions-heading" className="scroll-mt-20 border-t border-(--rule) py-20 sm:py-28">
        <div className="mx-auto grid max-w-6xl items-start gap-10 px-4 sm:px-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] lg:pl-48">
          <h2 id="questions-heading" className={headingClass}>Before you start</h2>
          <Accordion type="single" collapsible className="border-y border-(--rule) motion-reduce:[&_[data-slot=accordion-content]]:animate-none">
            {questions.map(({ question, answer }) => (
              <AccordionItem key={question} value={question} className="border-(--rule)">
                <AccordionTrigger className="items-center gap-4 rounded-none px-0 py-5 text-base hover:no-underline [&_svg]:[stroke-width:1.5]">{question}</AccordionTrigger>
                <AccordionContent className="h-auto pb-5 text-base leading-relaxed text-(--ink-soft)">{answer}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <section aria-labelledby="start-heading" className="cl-ruled border-t border-(--rule) py-24 text-center sm:py-32">
        <h2 id="start-heading" className={`${headingClass} px-4`}>{isSignedIn ? "Back to your academy." : "Open your academy in Edra."}</h2>
        <div className="mt-9 flex flex-col items-center gap-5">
          <PrimaryLink href={primaryHref} label={primaryLabel} />
          <a href="/pricing" className="text-sm font-medium underline decoration-(--margin) decoration-2 underline-offset-4">See pricing</a>
        </div>
      </section>
    </MarketingPage>
  );
}
