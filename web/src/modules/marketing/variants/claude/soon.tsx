import { HugeiconsIcon } from "@hugeicons/react";
import { future } from "../../catalog";

/** Planned features, written in pencil: everything above this section is already in ink. */
export function Soon() {
  return (
    <section id="soon" aria-labelledby="soon-heading" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-8">
        <div className="lg:pl-40">
          <h2 id="soon-heading" className="font-heading text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.05] font-semibold tracking-[-0.045em] text-(--pencil)">
            Pencilled in
          </h2>
          <p className="mt-3 text-lg text-(--ink-soft)">Coming soon. These aren’t available yet.</p>
        </div>
        <ul className="mt-12 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3 lg:pl-40">
          {future.map(tool => (
            <li key={tool.title} id={tool.href.slice(2)} className="scroll-mt-28 text-(--pencil)">
              <HugeiconsIcon icon={tool.icon} size={26} strokeWidth={1.5} aria-hidden="true" />
              <h3 className="mt-3 w-fit font-heading text-lg font-semibold text-(--ink-soft) underline decoration-(--pencil) decoration-dashed decoration-1 underline-offset-[6px]">
                {tool.title}<span className="sr-only"> (coming soon)</span>
              </h3>
              <p className="mt-2 max-w-[36ch]">{tool.detail}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
