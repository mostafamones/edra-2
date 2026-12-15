import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AcademyTour } from "./tour";
import { tools } from "./catalog";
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
  { question: "Is there a mobile app?", answer: "Yes. With the instructor companion for iPhone and Android, you can run sessions, scan student codes and grade paper exams." },
];

export function MarketingHome(props: NavProps) {
  const { isSignedIn, primaryHref } = props;
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  return (
    <div className="min-h-screen overflow-x-clip bg-background text-foreground">
      <MarketingNav {...props} />
      <main>
        <section aria-labelledby="home-heading" className="relative isolate text-center">
          <div className="relative pt-14 pb-24 sm:pt-20 sm:pb-20 lg:pt-24">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 -bottom-[min(14vw,13rem)] -z-10 bg-linear-to-b from-[#f6faf3] via-[#e3f5ef] to-[#fff6d8] dark:from-[#101e1c] dark:via-[#143a33] dark:to-[#427867]">
              <img src="/marketing/campus.webp" alt="" width={2400} height={900} className="absolute inset-x-0 bottom-0 h-[37.5vw] max-h-[36rem] w-full dark:brightness-70" />
            </div>
            <div className={cn(container, "text-[#102f25] dark:text-white")}>
              <h1 id="home-heading" className="font-heading text-[clamp(1.75rem,8.35vw,5.25rem)] leading-[1.07] font-semibold tracking-[-0.06em]">
                Run your academy.
                <em className="block font-serif text-[1.15em] leading-none font-normal tracking-[-0.055em] text-[#137346] dark:text-emerald-300">Know every student.</em>
              </h1>
              <p className="mx-auto mt-6 max-w-[46ch] text-balance text-base leading-relaxed text-[#38544b] sm:text-xl dark:text-emerald-50/85">
                Manage classes, attendance, lessons and exams in Edra, whether you teach online or in person.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Button asChild size="lg" className="group/cta h-12 gap-2 rounded-full bg-[#10633d] px-6 text-base text-white shadow-md hover:bg-[#09482c]">
                  <a href={primaryHref}>{primaryLabel}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="transition-transform group-hover/cta:translate-x-1" aria-hidden="true" /></a>
                </Button>
                <Button asChild size="lg" variant="outline" className="h-12 rounded-full border-black/10 bg-white/90 px-6 text-base dark:bg-background"><a href="#students">Explore Edra</a></Button>
              </div>
            </div>
          </div>
          <figure className="relative mx-auto w-[92%] max-w-[66rem] rounded-2xl bg-white/40 p-1.5 shadow-2xl shadow-emerald-950/20 ring-1 ring-white/70 backdrop-blur-md sm:w-[78%] sm:rounded-[1.65rem] sm:p-2.5">
            <div className="overflow-hidden rounded-xl sm:rounded-2xl">
              <img src="/marketing/students.webp" width={2304} height={1350} fetchPriority="high" alt="Edra’s Students page with a searchable roster, student labels, levels and groups." className="block h-auto w-[175%] max-w-none sm:w-full" />
            </div>
          </figure>
        </section>

        <AcademyTour />
        <MobileShowcase className="bg-emerald-50/60 dark:bg-emerald-950/30" />

        <section id="tools" aria-labelledby="tools-heading" className={cn(container, "scroll-mt-16 py-20 sm:py-28")}>
          <h2 id="tools-heading" className={title}>The work between classes.</h2>
          <ul className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map(tool => (
              <li key={tool.title} className="flex gap-4 border-t pt-5">
                <HugeiconsIcon icon={tool.icon} size={24} strokeWidth={1.5} className="shrink-0 text-primary dark:text-emerald-300" aria-hidden="true" />
                <div>
                  <h3 className="flex items-center gap-2 text-lg font-semibold">{tool.title}{tool.soon && <Badge variant="secondary">Soon</Badge>}</h3>
                  <p className="mt-1 text-muted-foreground">{tool.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <div id="family" className="mt-14 flex scroll-mt-24 flex-col items-start gap-3 rounded-2xl bg-muted p-7 sm:flex-row sm:items-center sm:gap-6">
            <Badge variant="outline">Soon</Badge>
            <h3 className="shrink-0 text-xl font-semibold">Parent reports & messages</h3>
            <p className="text-muted-foreground">Share attendance and results with families and follow up with a message.</p>
          </div>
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
      <MarketingFooter />
    </div>
  );
}
