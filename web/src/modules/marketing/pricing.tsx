import { features, mobile } from "./catalog";
import { Tick } from "./marks";
import type { NavProps } from "./nav";
import { headingClass, MarketingPage, PrimaryLink } from "./page";

const groups = [
  { title: "Academy workspace", items: features },
  { title: "Mobile apps", items: mobile },
];

const start = 500;
const step = 140;

/** Pricing drawn on the same exercise book: one plan, written up as a sheet with everything on it ticked off. */
export function MarketingPricing(props: NavProps) {
  let drawn = 0;

  return (
    <MarketingPage {...props} current="pricing">
      <section aria-labelledby="pricing-heading" className="cl-ruled relative">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pt-32 pb-24 sm:px-8 lg:min-h-svh lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] lg:gap-12 lg:pt-28 lg:pl-48">
          <div>
            <h1 id="pricing-heading" className="cl-rise font-heading text-[clamp(2.6rem,5.6vw,4.6rem)] leading-[1] font-semibold tracking-[-0.055em] text-balance">
              One plan, with everything in it.
            </h1>
            <p className="cl-rise mt-7 max-w-[38ch] text-lg leading-relaxed text-(--ink-soft) [animation-delay:120ms] sm:text-xl">
              Early access is open. Every feature and both apps come with it.
            </p>
            <div className="cl-rise mt-9 flex flex-wrap items-center gap-x-6 gap-y-4 [animation-delay:220ms]">
              <PrimaryLink href={props.primaryHref} label={props.isSignedIn ? "Go to app" : "Get started"} />
              {!props.isSignedIn && (
                <a href={props.signInHref} className="font-medium underline decoration-(--margin) decoration-2 underline-offset-[6px] hover:decoration-(--ink)">Sign in</a>
              )}
            </div>
          </div>

          <figure aria-labelledby="plan-name"
            className="cl-sheet cl-rise relative mx-auto w-full max-w-md rotate-[1deg] rounded-sm shadow-[0_40px_90px_-30px_rgb(0_0_0/0.9)] ring-1 ring-white/10 [animation-delay:300ms] motion-safe:transition-transform motion-safe:duration-500 hover:rotate-0">
            <div className="flex items-baseline justify-between gap-4 border-b-2 border-(--ink) px-5 pt-5 pb-3">
              <p id="plan-name" className="font-heading text-lg font-semibold tracking-tight">Early access</p>
              <p className="text-sm text-(--ink-soft)">Everything included</p>
            </div>
            {groups.map(group => (
              <div key={group.title} className="px-5 pt-4 pb-1">
                <h2 className="text-sm font-medium text-(--margin)">{group.title}</h2>
                <ul className="mt-1">
                  {group.items.map(item => (
                    <li key={item.title} className="flex h-11 items-center justify-between gap-4 border-b border-(--rule) last:border-0">
                      <a href={item.href} className="hover:underline hover:decoration-(--margin) hover:underline-offset-4">{item.title}</a>
                      <Tick animate delay={start + drawn++ * step} className="size-6" />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="mt-3 border-t-2 border-(--ink)" />
          </figure>
        </div>
      </section>

      <section aria-labelledby="pricing-start" className="border-t border-(--rule) py-24 text-center sm:py-28">
        <h2 id="pricing-start" className={`${headingClass} px-4`}>{props.isSignedIn ? "Back to your academy." : "Open your academy in Edra."}</h2>
        <div className="mt-9 flex justify-center">
          <PrimaryLink href={props.primaryHref} label={props.isSignedIn ? "Go to app" : "Get started"} />
        </div>
      </section>
    </MarketingPage>
  );
}
