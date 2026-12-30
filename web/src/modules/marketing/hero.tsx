import { useRef } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";

export function Hero({ primaryHref, primaryLabel }: { primaryHref: string; primaryLabel: string }) {
  const dashboard = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: dashboard, offset: ["start 70%", "center center"] });
  const sky = useTransform(scrollYProgress, [0, 1], ["0%", "-24%"]);
  const hills = useTransform(scrollYProgress, [0, 1], [1, 1.24]);
  const near = useTransform(scrollYProgress, [0, 1], [1, 1.55]);
  const lift = useTransform(scrollYProgress, [0, 0.7], ["0%", "-45%"]);
  const fade = useTransform(scrollYProgress, [0, 0.48], [1, 0]);
  const shade = useTransform(scrollYProgress, [0.32, 0.88], [0, 1]);
  const visibility = useTransform(scrollYProgress, progress => progress >= 0.48 ? "hidden" : "visible");
  const tilt = useTransform(scrollYProgress, [0, 1], [10, 0]);
  const zoom = useTransform(scrollYProgress, [0, 1], [0.88, 1]);

  return (
    <section aria-labelledby="home-heading" className="relative isolate text-center">
      <div className="relative flex min-h-svh flex-col items-center justify-center overflow-hidden bg-linear-to-b from-[#f6faf3] via-[#e3f5ef] to-[#fff6d8] pt-24 pb-[36svh] motion-safe:sticky motion-safe:top-0 dark:from-[#101e1c] dark:via-[#143a33] dark:to-[#427867]">
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[min(60svh,64vw)] sm:h-[min(64svh,44vw)] dark:brightness-75 motion-reduce:*:transform-none!">
          <motion.img style={{ y: sky }} src="/marketing/sky.webp" alt="" className="absolute -top-[20%] h-auto w-full sm:top-0 sm:h-full" />
          <motion.img style={{ scale: hills }} src="/marketing/hills.webp" alt="" className="absolute inset-0 size-full origin-bottom" />
          <motion.img style={{ scale: near }} src="/marketing/campus.webp" alt="" className="absolute bottom-0 left-0 h-full w-[48%] origin-[90%_bottom] sm:w-[30%]" />
          <motion.img style={{ scale: near }} src="/marketing/trees.webp" alt="" className="absolute right-0 bottom-0 h-full w-[48%] origin-[10%_bottom] sm:w-[30%]" />
        </div>
        <motion.div style={{ y: lift, opacity: fade, visibility }} className="relative w-full px-3 text-[#102f25] motion-reduce:visible! motion-reduce:transform-none! motion-reduce:opacity-100! dark:text-white">
          <h1 id="home-heading" className="font-heading text-[clamp(1.75rem,min(9vw,11svh),6.5rem)] leading-[1.07] font-semibold tracking-[-0.06em] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-6 motion-safe:duration-700">
            Run your academy.
            <em className="block font-serif text-[1.15em] leading-none font-normal tracking-[-0.055em] text-[#137346] dark:text-emerald-300">Know every student.</em>
          </h1>
          <p className="mx-auto mt-6 max-w-[46ch] text-balance text-base leading-relaxed text-[#38544b] sm:text-xl dark:text-emerald-50/85">
            Manage classes, attendance, lessons and exams in Edra, whether you teach online or in person.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg" className="group/cta h-12 gap-2 rounded-full bg-[#10633d] px-5 text-base text-white shadow-md hover:bg-[#09482c]">
              <a href={primaryHref}>{primaryLabel}<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="transition-transform group-hover/cta:translate-x-1" aria-hidden="true" /></a>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 rounded-full border-black/10 bg-white/90 px-5 text-base dark:bg-background"><a href="#students">Explore Edra</a></Button>
          </div>
        </motion.div>
        <motion.div aria-hidden="true" style={{ opacity: shade }} className="pointer-events-none absolute inset-0 bg-background motion-reduce:hidden" />
      </div>
      <div ref={dashboard} id="dashboard" className="relative -mt-[30svh] scroll-mt-24 pb-[12svh] perspective-[1600px] motion-reduce:pb-0">
        <motion.figure style={{ rotateX: tilt, scale: zoom }} className="mx-auto w-[92%] max-w-[min(72rem,130svh)] rounded-2xl bg-foreground/10 p-1.5 shadow-2xl shadow-emerald-950/20 ring-1 ring-foreground/10 backdrop-blur-md motion-reduce:transform-none! sm:w-[82%] sm:rounded-[1.65rem] sm:p-2.5">
          <div className="overflow-hidden rounded-xl sm:rounded-2xl">
            <img src="/marketing/edrahome.png" width={3344} height={1960} alt="Edra’s academy dashboard showing attendance trends, assignment performance, alerts and students to watch." className="block h-auto w-[140%] max-w-none sm:w-full" />
          </div>
        </motion.figure>
      </div>
    </section>
  );
}
