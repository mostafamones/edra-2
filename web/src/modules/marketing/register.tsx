import { HugeiconsIcon } from "@hugeicons/react";
import { LaptopIcon, QrCodeIcon } from "@hugeicons/core-free-icons";
import { PenRing, Tick } from "./marks";

const roster = [
  { name: "Mariam Hassan", time: "8:57", online: false },
  { name: "Adam Youssef", time: "8:58", online: true },
  { name: "Laila Mostafa", time: "8:58", online: false },
  { name: "Omar Farid", time: null, online: false },
  { name: "Nour Adel", time: "9:01", online: true },
];

const start = 650;
const step = 260;

/**
 * The hero's class register. Students who walked in and students who joined online share the same list; only the
 * small mark beside each time tells them apart. Ticks are drawn in one by one, then the absence is ringed in red pen.
 */
export function Register() {
  const present = roster.filter(row => row.time).length;

  return (
    <figure aria-label={`Grade 10 Maths register: ${present} present, ${roster.length - present} absent`}
      className="cl-sheet relative mx-auto w-full max-w-md rotate-[1.2deg] rounded-sm shadow-[0_40px_90px_-30px_rgb(0_0_0/0.9)] ring-1 ring-white/10 motion-safe:transition-transform motion-safe:duration-500 hover:rotate-0">
      <div className="border-b-2 border-(--ink) px-5 pt-5 pb-3">
        <p className="font-heading text-lg font-semibold tracking-tight">Grade 10 Maths</p>
        <p className="text-sm text-(--ink-soft)">Monday, 9:00 am</p>
      </div>
      <ol aria-hidden="true" className="px-5 text-[15px]">
        {roster.map((row, index) => {
          const delay = start + index * step;
          return (
            <li key={row.name} className="grid h-12 grid-cols-[1fr_auto_2.75rem] items-center gap-3 border-b border-(--rule) last:border-0">
              <span className={row.time ? undefined : "text-(--ink-soft)"}>{row.name}</span>
              <span className="flex items-center gap-1.5 text-sm text-(--ink-soft) tabular-nums">
                {row.time && <HugeiconsIcon icon={row.online ? LaptopIcon : QrCodeIcon} size={14} strokeWidth={1.5} className="opacity-70" />}
                {row.time ?? "Absent"}
              </span>
              <span className="grid place-items-center">
                {row.time
                  ? <Tick animate delay={delay} className="size-7" />
                  : <span className="relative px-3 py-1.5 font-heading text-lg leading-none font-semibold text-(--margin)">A<PenRing animate delay={start + roster.length * step + 150} className="inset-0 size-full" /></span>}
              </span>
            </li>
          );
        })}
      </ol>
      <figcaption className="flex justify-between border-t-2 border-(--ink) px-5 py-3 text-sm font-medium">
        <span>{present} present</span><span className="text-(--margin)">{roster.length - present} absent</span>
      </figcaption>
    </figure>
  );
}
