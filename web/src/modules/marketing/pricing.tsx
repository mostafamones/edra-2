import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { features, mobile } from "./catalog";
import { MarketingFooter } from "./footer";
import { MarketingNav, type NavProps } from "./nav";

export function MarketingPricing(props: NavProps) {
  return (
    <div id="top" className="flex min-h-screen flex-col bg-background text-foreground">
      <MarketingNav {...props} pricing />
      <main className="mx-auto w-full max-w-[62rem] flex-1 px-4 pt-32 pb-20 sm:px-8 sm:pt-40 sm:pb-28">
        <h1 className="text-center font-heading text-[clamp(2.4rem,5vw,4rem)] leading-tight font-semibold tracking-[-0.05em]">
          One plan. <em className="inline-block font-serif font-normal text-primary dark:text-emerald-300">Everything included.</em>
        </h1>
        <Card className="mt-10 grid gap-0 rounded-3xl p-0 shadow-xl shadow-emerald-950/10 md:grid-cols-[0.9fr_1.1fr]">
          <div className="relative isolate overflow-hidden bg-linear-to-b from-[#103e30] to-[#427867] px-7 pt-8 pb-32 text-white sm:px-10 sm:pt-10">
            <Badge className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-950">Launch period · 10 seats</Badge>
            <p className="mt-8 text-base text-emerald-50/85">Starting from</p>
            <p className="mt-1 flex items-baseline gap-2"><span className="font-heading text-6xl font-semibold tracking-tight">1,999</span><span className="text-base">/ month</span></p>
            <Button asChild size="lg" className="mt-7 h-11 rounded-full bg-white px-6 text-emerald-950 hover:bg-emerald-50">
              <a href={props.primaryHref}>{props.isSignedIn ? "Go to app" : "Get started"}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" /></a>
            </Button>
            <div aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 h-36">
              <img src="/marketing/hills.webp" alt="" className="absolute size-full" />
              <img src="/marketing/campus.webp" alt="" className="absolute bottom-0 h-full" />
              <img src="/marketing/trees.webp" alt="" className="absolute right-0 bottom-0 h-full" />
            </div>
          </div>
          <div className="grid content-center gap-8 p-7 sm:p-10">
            {[{ title: "Academy workspace", items: features }, { title: "Mobile apps", items: mobile }].map(group => (
              <section key={group.title}>
                <h2 className="font-heading text-lg font-semibold tracking-tight">{group.title}</h2>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {group.items.map(item => <li key={item.title}><a href={item.href} className="flex items-center gap-2 hover:underline"><HugeiconsIcon icon={CheckmarkCircle02Icon} size={17} strokeWidth={1.5} className="shrink-0 text-primary dark:text-emerald-300" aria-hidden="true" />{item.title}</a></li>)}
                </ul>
              </section>
            ))}
          </div>
        </Card>
      </main>
      <MarketingFooter {...props} />
    </div>
  );
}
