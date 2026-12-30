import { features, mobile } from "./catalog";
import { Tick } from "./marks";
import type { NavProps } from "./nav";
import { headingClass, MarketingPage, PrimaryLink } from "./page";

const groups = [
  { title: "Academy workspace", items: features },
  { title: "Mobile apps", items: mobile },
];

const seats = { total: 10, taken: 1 };
const left = seats.total - seats.taken;

const start = 900;
const step = 140;

/** A red-pen cross that strikes off a taken seat. */
function PenCross() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className="size-4/5 text-(--margin)">
      {["M5 5.5c4.6 4.2 9 8.6 13.6 13", "M18.6 5c-4.8 4.4-9 8.8-13.4 13.6"].map((d, index) => (
        <path key={d} d={d} pathLength={1} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" className="cl-ink cl-draw" style={{ animationDelay: `${500 + index * 180}ms` }} />
      ))}
    </svg>
  );
}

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
              Early access has 10 seats. Start with a 14-day free trial, then pay 2,000 EGP a month for every feature and both apps.
            </p>
            <div className="cl-rise mt-9 flex flex-wrap items-center gap-x-6 gap-y-4 [animation-delay:220ms]">
              <PrimaryLink href={props.primaryHref} label={props.isSignedIn ? "Go to app" : "Start free trial"} />
              {!props.isSignedIn && (
                <a href={props.signInHref} className="font-medium underline decoration-(--margin) decoration-2 underline-offset-[6px] hover:decoration-(--ink)">Sign in</a>
              )}
            </div>
          </div>

          <figure aria-labelledby="plan-name"
            className="cl-sheet cl-rise relative mx-auto w-full max-w-md rotate-[1deg] rounded-sm shadow-[0_40px_90px_-30px_rgb(0_0_0/0.9)] ring-1 ring-white/10 [animation-delay:300ms] motion-safe:transition-transform motion-safe:duration-500 hover:rotate-0">
            <div className="border-b-2 border-(--ink) px-5 pt-5 pb-4">
              <div className="flex items-baseline justify-between gap-4">
                <p id="plan-name" className="font-heading text-lg font-semibold tracking-tight">Early access</p>
                <p className="text-sm text-(--tick)">14 days free</p>
              </div>
              <p className="mt-3 flex items-baseline gap-2">
                <span className="font-heading text-5xl font-semibold tracking-[-0.04em] tabular-nums">2,000</span>
                <span className="text-(--ink-soft)">EGP / month</span>
              </p>
            </div>
            <div className="border-b border-(--rule) px-5 py-4">
              <ol aria-label={`${seats.taken} of ${seats.total} seats taken, ${left} left`} className="grid grid-cols-10 gap-1.5">
                {Array.from({ length: seats.total }, (_, seat) => (
                  <li key={seat} className={seat < seats.taken
                    ? "relative grid aspect-square place-items-center rounded-[3px] bg-(--margin)/15 ring-1 ring-(--margin)/60"
                    : "aspect-square rounded-[3px] border border-dashed border-(--ink-soft)/40"}>
                    {seat < seats.taken && <PenCross />}
                  </li>
                ))}
              </ol>
              <p aria-hidden="true" className="mt-2.5 flex justify-between text-sm">
                <span className="text-(--ink-soft)">{seats.taken} taken</span>
                <span className="font-medium text-(--tick)">{left} seats left</span>
              </p>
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
          <PrimaryLink href={props.primaryHref} label={props.isSignedIn ? "Go to app" : "Start free trial"} />
        </div>
      </section>
    </MarketingPage>
  );
}
