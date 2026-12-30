import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AcademyTour } from "./tour";
import { Hero } from "./hero";
import { useLandingScroll } from "./scroll";
import { future } from "./catalog";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { cn } from "@/lib/utils";
import { MarketingFooter } from "./footer";
import { MobileShowcase } from "./mobile";
import { MarketingNav, type NavProps } from "./nav";
import { Reveal } from "./reveal";

const container = "mx-auto w-full max-w-[76rem] px-4 sm:px-8 lg:px-10";
const title = "text-balance font-heading text-[clamp(2rem,4.4vw,3.4rem)] font-semibold leading-[1.04] tracking-[-0.045em]";

const questions = [
  { question: "Can I teach in person and online in the same academy?", answer: "Yes. Edra supports classroom, online and hybrid students, with attendance and results kept on the same student record." },
  { question: "Can I add students before they have an account?", answer: "Yes. Staff can add or import students and record attendance and marks before the students join online." },
  { question: "What does “Soon” mean?", answer: "Features marked “Soon” are planned but not yet available." },
  { question: "Which mobile app should I use?", answer: "Use Edra for staff to run sessions, mark exams and post announcements. Use Edra Student to join your academy, study lessons and see your results. Both apps support iOS and Android." },
];

export function MarketingHome(props: NavProps) {
  useLandingScroll();
  const { isSignedIn, primaryHref } = props;
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  return (
    <div id="top" className="min-h-screen overflow-x-clip bg-background text-foreground">
      <MarketingNav {...props} />
      <main>
        <Hero primaryHref={primaryHref} primaryLabel={primaryLabel} />

        <AcademyTour />
        <MobileShowcase className="bg-emerald-50/60 dark:bg-emerald-950/30" />

        <section id="soon" aria-labelledby="soon-heading" className={cn(container, "scroll-mt-20 py-16 sm:py-20")}>
          <Badge className="mb-4">Soon</Badge>
          <h2 id="soon-heading" className={title}>What’s next for Edra</h2>
          <ul className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {future.map((tool, index) => (
              <li key={tool.title} id={tool.href.slice(2)} className="scroll-mt-32">
                <Reveal delay={(index % 3) * 70} className="flex gap-4 border-t pt-5">
                  <HugeiconsIcon icon={tool.icon} size={24} strokeWidth={1.5} className="shrink-0 text-primary dark:text-emerald-300" aria-hidden="true" />
                  <div>
                    <h3 className="text-lg font-semibold">{tool.title}</h3>
                    <p className="mt-1 text-muted-foreground">{tool.detail}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>
        <section id="questions" aria-labelledby="questions-heading" className="scroll-mt-16 border-t py-16 sm:py-24">
          <div className={cn(container, "grid items-start gap-8 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] md:gap-12")}>
            <h2 id="questions-heading" className={title}>Before you start</h2>
            <Accordion type="single" collapsible className="border-y motion-reduce:[&_[data-slot=accordion-content]]:animate-none">
              {questions.map(({ question, answer }) => (
                <AccordionItem key={question} value={question}>
                  <AccordionTrigger className="items-center gap-4 rounded-none px-0 py-5 text-base hover:no-underline [&_svg]:[stroke-width:1.5]">
                    {question}
                  </AccordionTrigger>
                  <AccordionContent className="h-auto pb-5 text-base leading-relaxed text-muted-foreground">
                    {answer}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        </section>

        <section aria-labelledby="start-heading" className="bg-[#103e30] py-20 text-center text-white sm:py-28">
          <Reveal>
            <h2 id="start-heading" className={cn(title, "px-4")}>{isSignedIn ? "Back to your academy." : "Start with your first class."}</h2>
            <Button asChild size="lg" variant="secondary" className="group/cta mt-8 h-11 gap-2 rounded-full px-6">
              <a href={primaryHref}>{primaryLabel}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="transition-transform group-hover/cta:translate-x-1" aria-hidden="true" /></a>
            </Button>
            <a href="/pricing" className="mx-auto mt-5 block w-fit text-sm underline underline-offset-4">See pricing</a>
          </Reveal>
        </section>
      </main>
      <MarketingFooter {...props} />
    </div>
  );
}
