import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { MarketingBrand } from "../../brand";
import type { NavProps } from "../../nav";
import { Apps } from "./apps";
import { Hero } from "./hero";
import { Nav } from "./nav";
import { paperStyles } from "./marks";
import { useSmoothScroll } from "./scroll";
import { Soon } from "./soon";
import { Week } from "./week";

const footerLinks = [
  { label: "A week in Edra", href: "#week" },
  { label: "Apps", href: "#apps" },
  { label: "Soon", href: "#soon" },
  { label: "Pricing", href: "/pricing" },
];

const questions = [
  { question: "Is Edra a learning platform or a way to run my academy?", answer: "Both. Lessons, exams and results live in Edra, and so do your classes, attendance and student records." },
  { question: "Can I teach in person and online in the same academy?", answer: "Yes. Classroom, online and hybrid students all keep their attendance and results on the same student record." },
  { question: "Can I add students before they have an account?", answer: "Yes. Add or import students, then record attendance and marks before they join online." },
  { question: "Which app do I need?", answer: "Staff use Edra for staff to run sessions, grade paper exams and post announcements. Students use Edra Student to join, study lessons and see results. Both are on iOS and Android." },
  { question: "What does “Soon” mean?", answer: "It’s planned but not available yet." },
];

const heading = "font-heading text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.05] font-semibold tracking-[-0.045em]";
const primaryButton = "group/cta h-12 gap-2 rounded-full bg-(--tick) px-6 text-base text-white hover:bg-(--tick)/90 dark:text-[#050505]";

function PrimaryLink({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild size="lg" className={primaryButton}>
      <a href={href}>{label}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="transition-transform group-hover/cta:translate-x-1" aria-hidden="true" /></a>
    </Button>
  );
}

/** Edra's landing page drawn as a page from a teacher's exercise book. */
export function ClaudeHome({ isSignedIn, primaryHref, signInHref }: NavProps) {
  useSmoothScroll();
  const primaryLabel = isSignedIn ? "Go to app" : "Get started";

  return (
    <div id="top" className="cl-paper relative min-h-screen overflow-x-clip bg-(--paper) text-(--ink) selection:bg-(--margin)/25">
      <style>{paperStyles}</style>
      <span aria-hidden="true" className="cl-grain pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay dark:opacity-[0.07] dark:mix-blend-soft-light" />
      {/* The exercise book’s margin rule runs the length of the page; the week’s days sit to its left. */}
      <span aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-[calc(max(0rem,50%-36rem)+9.5rem-1px)] z-10 hidden w-0.5 bg-(--margin)/55 lg:block" />

      <Nav isSignedIn={isSignedIn} primaryHref={primaryHref} signInHref={signInHref} />

      <main>
        <Hero actions={<>
          <PrimaryLink href={primaryHref} label={primaryLabel} />
          <a href="#week" className="font-medium underline decoration-(--margin) decoration-2 underline-offset-[6px] hover:decoration-(--ink)">See a week in Edra</a>
        </>} />

        <Week />
        <Apps />
        <Soon />

        <section id="questions" aria-labelledby="questions-heading" className="scroll-mt-20 border-t border-(--rule) py-20 sm:py-28">
          <div className="mx-auto grid max-w-6xl items-start gap-10 px-4 sm:px-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] lg:pl-48">
            <h2 id="questions-heading" className={heading}>Before you start</h2>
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
          <h2 id="start-heading" className={`${heading} px-4`}>{isSignedIn ? "Back to your academy." : "Open your academy in Edra."}</h2>
          <div className="mt-9 flex flex-col items-center gap-5">
            <PrimaryLink href={primaryHref} label={primaryLabel} />
            <a href="/pricing" className="text-sm font-medium underline decoration-(--margin) decoration-2 underline-offset-4">See pricing</a>
          </div>
        </section>
      </main>

      <footer className="border-t border-(--rule) pb-24">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-12 sm:flex-row sm:items-start sm:justify-between sm:px-8">
          <div className="space-y-3">
            <MarketingBrand />
            <p className="text-sm text-(--ink-soft)">© {new Date().getUTCFullYear()} Edra</p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-12 gap-y-3 text-sm text-(--ink-soft) sm:grid-cols-3">
            {[...footerLinks, { label: "Questions", href: "#questions" }, ...(isSignedIn ? [] : [{ label: "Sign in", href: signInHref }])].map(link => (
              <a key={link.label} href={link.href} className="hover:text-(--ink)">{link.label}</a>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}
