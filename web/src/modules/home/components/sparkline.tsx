import { useId } from "react";
import { cn } from "cn";

type Props = {
  values: (number | null)[];
  domain?: [number, number];
  className?: string;
};

const WIDTH = 100;
const HEIGHT = 32;
const PAD = 2;

/** Pure SVG area sparkline; scales via CSS without ResizeObserver or Recharts overhead. */
export function Sparkline({ values, domain, className }: Props) {
  const id = `spark${useId().replace(/:/g, "")}`;
  const points = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (points.length === 0) return null;

  const min = domain ? domain[0] : Math.min(...points);
  const max = domain ? domain[1] : Math.max(...points);
  const span = max - min || 1;
  const plotH = HEIGHT - PAD * 2;
  const yFor = (v: number) => PAD + plotH - ((Math.min(max, Math.max(min, v)) - min) / span) * plotH;

  const coords = points.length === 1
    ? [{ x: 0, y: yFor(points[0]) }, { x: WIDTH, y: yFor(points[0]) }]
    : points.map((v, i) => ({ x: (i / (points.length - 1)) * WIDTH, y: yFor(v) }));

  // Smooth cubic Bezier segments with zero-overshoot horizontal tangents.
  let line = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(2);
    line += ` C ${cx} ${prev.y.toFixed(2)}, ${cx} ${curr.y.toFixed(2)}, ${curr.x.toFixed(2)} ${curr.y.toFixed(2)}`;
  }
  const area = `${line} L ${WIDTH} ${HEIGHT} L 0 ${HEIGHT} Z`;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn("pointer-events-none text-muted-foreground [mask-image:linear-gradient(to_right,transparent,black_45%)]", className)}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.28} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeOpacity={0.7} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
