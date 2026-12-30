import { useId } from "react";
import { cn } from "@/lib/utils";

export type ChartPoint = { x: number; y: number };

const WIDTH = 100;
const HEIGHT = 40;
const TOP = 4;
const BOTTOM = 34;

/** Fritsch-Carlson monotone cubic Bezier path matching Recharts `type="monotone"` without JS resize observers. */
export function monotonePath(points: ChartPoint[]): string {
  const n = points.length;
  if (n < 2) return "";
  if (n === 2) {
    return `M${points[0].x.toFixed(2)},${points[0].y.toFixed(2)} L${points[1].x.toFixed(2)},${points[1].y.toFixed(2)}`;
  }

  const h = new Array<number>(n - 1);
  const d = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = points[i + 1].x - points[i].x;
    d[i] = h[i] === 0 ? 0 : (points[i + 1].y - points[i].y) / h[i];
  }

  const m = new Array<number>(n);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }

  const clampEnd = (slope: number, secant: number) => {
    if (slope * secant <= 0) return 0;
    return Math.abs(slope) > 3 * Math.abs(secant) ? 3 * secant : slope;
  };
  m[0] = clampEnd(((2 * h[0] + h[1]) * d[0] - h[0] * d[1]) / (h[0] + h[1]), d[0]);
  m[n - 1] = clampEnd(((2 * h[n - 2] + h[n - 3]) * d[n - 2] - h[n - 2] * d[n - 3]) / (h[n - 2] + h[n - 3]), d[n - 2]);

  let path = `M${points[0].x.toFixed(2)},${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = h[i] / 3;
    const cp1x = points[i].x + dx;
    const cp1y = points[i].y + m[i] * dx;
    const cp2x = points[i + 1].x - dx;
    const cp2y = points[i + 1].y - m[i + 1] * dx;
    path += ` C${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${points[i + 1].x.toFixed(2)},${points[i + 1].y.toFixed(2)}`;
  }
  return path;
}

/**
 * Lightweight pure-SVG area sparkline with monotone interpolation and left-edge fade.
 * Scales smoothly with CSS without Recharts, ResizeObserver, or runtime style injection.
 */
export function Sparkline({
  values,
  domain,
  connectNulls = true,
  className,
}: {
  values: (number | null)[];
  domain?: readonly [number, number];
  connectNulls?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const numeric = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (numeric.length < 2) return null;

  const min = domain ? domain[0] : Math.min(...numeric);
  const max = domain ? domain[1] : Math.max(...numeric);
  const span = max - min;
  const toY = (value: number) => {
    const clamped = domain ? Math.min(max, Math.max(min, value)) : value;
    if (span === 0) return (TOP + BOTTOM) / 2;
    return BOTTOM - ((clamped - min) / span) * (BOTTOM - TOP);
  };

  const runs: ChartPoint[][] = [];
  if (connectNulls) {
    const step = WIDTH / (numeric.length - 1);
    runs.push(numeric.map((value, index) => ({ x: index * step, y: toY(value) })));
  } else {
    const count = values.length;
    const step = count > 1 ? WIDTH / (count - 1) : 0;
    let current: ChartPoint[] = [];
    for (let index = 0; index < count; index++) {
      const value = values[index];
      if (value !== null && Number.isFinite(value)) {
        current.push({ x: index * step, y: toY(value) });
      } else if (current.length) {
        if (current.length >= 2) runs.push(current);
        current = [];
      }
    }
    if (current.length >= 2) runs.push(current);
  }

  if (runs.length === 0) return null;

  const fillId = `spark-fill-${uid}`;
  const fadeId = `spark-fade-${uid}`;
  const maskId = `spark-mask-${uid}`;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn("pointer-events-none block text-muted-foreground", className)}
    >
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.28} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
        <linearGradient id={fadeId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="white" stopOpacity={0} />
          <stop offset="45%" stopColor="white" stopOpacity={1} />
        </linearGradient>
        <mask id={maskId}>
          <rect x="0" y="0" width={WIDTH} height={HEIGHT} fill={`url(#${fadeId})`} />
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
        {runs.map((run, index) => {
          const line = monotonePath(run);
          const first = run[0];
          const last = run[run.length - 1];
          const area = `${line} L${last.x.toFixed(2)},${BOTTOM} L${first.x.toFixed(2)},${BOTTOM} Z`;
          return (
            <g key={index}>
              <path d={area} fill={`url(#${fillId})`} />
              <path d={line} fill="none" stroke="currentColor" strokeOpacity={0.7} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
            </g>
          );
        })}
      </g>
    </svg>
  );
}
