import { useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { monotonePath, type ChartPoint } from "./sparkline";

/** Clean integer ticks covering `[0, maxValue]` in 4–5 intervals. */
export function niceIntegerTicks(maxValue: number): number[] {
  const safeMax = Math.max(0, maxValue);
  if (safeMax <= 4) return [0, 1, 2, 3, 4];
  const rawStep = safeMax / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = Math.max(1, Math.ceil(nice * magnitude));
  const top = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return ticks;
}

/**
 * Picks evenly spaced X-axis tick indices up to `maxTicks` so labels never collide or truncate.
 * Avoids forcing a cramped final tick right next to the previous tick.
 */
export function pickTickIndices(count: number, maxTicks: number): number[] {
  if (count <= 0) return [];
  if (count <= maxTicks) return Array.from({ length: count }, (_, index) => index);
  const step = Math.ceil(count / maxTicks);
  const picked: number[] = [];
  for (let index = 0; index < count; index += step) picked.push(index);
  const last = count - 1;
  const previous = picked[picked.length - 1] ?? 0;
  if (last - previous >= Math.ceil(step * 0.7)) picked.push(last);
  return picked;
}

type TooltipState = {
  index: number;
  x: number;
  y: number;
  /** True after the initial hover frame so subsequent moves glide smoothly without swooping in from (0, 0). */
  glide: boolean;
};

const TOOLTIP_GAP = 14;
const TOOLTIP_PAD = 6;

function computeTooltipPosition(
  anchorX: number,
  pointerY: number,
  plotWidth: number,
  plotHeight: number,
  tipWidth: number,
  tipHeight: number,
) {
  const preferLeft = anchorX + TOOLTIP_GAP + tipWidth > plotWidth - TOOLTIP_PAD;
  const rawX = preferLeft ? anchorX - TOOLTIP_GAP - tipWidth : anchorX + TOOLTIP_GAP;
  const x = Math.max(TOOLTIP_PAD, Math.min(plotWidth - tipWidth - TOOLTIP_PAD, rawX));
  const rawY = pointerY - tipHeight / 2;
  const y = Math.max(TOOLTIP_PAD, Math.min(Math.max(TOOLTIP_PAD, plotHeight - tipHeight - TOOLTIP_PAD), rawY));
  return { x, y };
}

export type AreaSeries<T> = {
  key: string;
  label: string;
  color: string;
  value: (item: T) => number;
  strokeWidth?: number;
  fillTopOpacity?: number;
  fillBottomOpacity?: number;
  /** Optional static dot styling per point (e.g., highlighting scores below 50%). */
  dot?: (item: T, active: boolean) => { color: string; size: number } | null;
};

/**
 * Pure SVG + CSS area chart with monotone curves, dashed horizontal gridlines, crisp HTML axis labels,
 * optional legend, and a smooth gliding tooltip. Resizes fluidly on every frame with zero ResizeObserver overhead.
 */
export function FluidAreaChart<T>({
  data,
  series,
  label,
  yTicks,
  yDomain,
  formatY = (value) => String(value),
  yAxisWidth = 36,
  maxXTicks = 8,
  renderTooltip,
  showLegend = false,
  className,
  ariaLabel,
}: {
  data: readonly T[];
  series: readonly AreaSeries<T>[];
  label: (item: T) => string;
  yTicks?: readonly number[];
  yDomain?: readonly [number, number];
  formatY?: (value: number) => string;
  yAxisWidth?: number;
  maxXTicks?: number;
  renderTooltip?: (item: T, index: number) => ReactNode;
  showLegend?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const plotRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<TooltipState | null>(null);

  const computedMax = data.reduce((best, item) => {
    let local = best;
    for (const s of series) {
      const value = s.value(item);
      if (Number.isFinite(value) && value > local) local = value;
    }
    return local;
  }, 0);

  const ticks = yTicks ? [...yTicks] : niceIntegerTicks(yDomain ? yDomain[1] : computedMax);
  const minY = yDomain ? yDomain[0] : (ticks[0] ?? 0);
  const maxY = yDomain ? yDomain[1] : (ticks[ticks.length - 1] ?? 1);
  const spanY = maxY - minY || 1;

  const count = data.length;
  const xFor = (index: number) => (count <= 1 ? 50 : (index / (count - 1)) * 100);
  const yFor = (value: number) => {
    const clamped = Math.min(maxY, Math.max(minY, value));
    return 100 - ((clamped - minY) / spanY) * 100;
  };

  const xTickIndices = pickTickIndices(count, maxXTicks);

  const handlePointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const index = count === 1 ? 0 : Math.round(ratio * (count - 1));
    const anchorX = (xFor(index) / 100) * rect.width;
    const pointerY = event.clientY - rect.top;
    const tipWidth = tipRef.current?.offsetWidth || 180;
    const tipHeight = tipRef.current?.offsetHeight || 88;
    const { x, y } = computeTooltipPosition(anchorX, pointerY, rect.width, rect.height, tipWidth, tipHeight);
    setHover((previous) => ({ index, x, y, glide: previous !== null }));
  };

  const active = hover?.index ?? null;
  const activeItem = active !== null ? data[active] : undefined;
  const activeX = active !== null ? xFor(active) : 0;

  return (
    <div
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      className={cn("flex min-w-0 flex-col select-none text-xs", className)}
    >
      <div className="flex min-h-0 flex-1 pt-2 pr-4">
        {/* Y-axis labels */}
        <div
          aria-hidden="true"
          className="relative shrink-0 pr-2 text-right text-[11px] text-muted-foreground tabular-nums"
          style={{ width: yAxisWidth }}
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-2 -translate-y-1/2 leading-none"
              style={{ top: `${yFor(tick)}%` }}
            >
              {formatY(tick)}
            </span>
          ))}
        </div>

        {/* Plot canvas */}
        <div
          ref={plotRef}
          className="relative min-h-0 min-w-0 flex-1"
          onPointerMove={renderTooltip ? handlePointer : undefined}
          onPointerEnter={renderTooltip ? handlePointer : undefined}
          onPointerLeave={renderTooltip ? () => setHover(null) : undefined}
        >
          {/* Horizontal grid lines */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {ticks.map((tick) => (
              <div
                key={tick}
                className="absolute inset-x-0 border-t border-dashed border-border/60"
                style={{ top: `${yFor(tick)}%` }}
              />
            ))}
          </div>

          {/* Monotone SVG curves + area gradients */}
          {count > 0 && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
            >
              <defs>
                {series.map((s) => (
                  <linearGradient key={s.key} id={`${uid}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={s.color} stopOpacity={s.fillTopOpacity ?? 0.25} />
                    <stop offset="100%" stopColor={s.color} stopOpacity={s.fillBottomOpacity ?? 0.02} />
                  </linearGradient>
                ))}
              </defs>
              {series.map((s) => {
                const points: ChartPoint[] = data.map((item, index) => ({
                  x: xFor(index),
                  y: yFor(s.value(item)),
                }));
                if (points.length < 2) return null;
                const line = monotonePath(points);
                const area = `${line} L${points[points.length - 1].x.toFixed(2)},100 L${points[0].x.toFixed(2)},100 Z`;
                return (
                  <g key={s.key}>
                    <path d={area} fill={`url(#${uid}-${s.key})`} />
                    <path
                      d={line}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.strokeWidth ?? 1.5}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })}
            </svg>
          )}

          {/* Crisp non-distorting HTML dots and smoothly gliding vertical hover cursor */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {hover !== null && (
              <div
                className={cn(
                  "absolute inset-y-0 w-px bg-border motion-reduce:transition-none",
                  hover.glide && "transition-[left] duration-150 ease-out",
                )}
                style={{ left: `${activeX}%` }}
              />
            )}
            {series.map((s) =>
              data.map((item, index) => {
                const isActive = active === index;
                const dotSpec = s.dot ? s.dot(item, isActive) : isActive ? { color: s.color, size: 7 } : null;
                if (!dotSpec) return null;
                return (
                  <span
                    key={`${s.key}-${index}`}
                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{
                      left: `${xFor(index)}%`,
                      top: `${yFor(s.value(item))}%`,
                      width: dotSpec.size,
                      height: dotSpec.size,
                      background: dotSpec.color,
                      boxShadow: isActive ? "0 0 0 2px var(--background)" : undefined,
                    }}
                  />
                );
              }),
            )}
          </div>

          {/* Smoothly gliding tooltip */}
          {renderTooltip && hover !== null && activeItem !== undefined && (
            <div
              ref={tipRef}
              className={cn(
                "pointer-events-none absolute top-0 left-0 z-20 will-change-transform motion-reduce:transition-none",
                hover.glide && "transition-transform duration-150 ease-out",
              )}
              style={{ transform: `translate3d(${hover.x}px, ${hover.y}px, 0)` }}
            >
              {renderTooltip(activeItem, hover.index)}
            </div>
          )}
        </div>
      </div>

      {/* X-axis labels */}
      <div
        aria-hidden="true"
        className="relative mt-2.5 h-4 pr-4 text-[11px] text-muted-foreground"
        style={{ paddingLeft: yAxisWidth }}
      >
        <div className="relative size-full">
          {xTickIndices.map((index, tickPosition) => {
            const xPct = xFor(index);
            const align = xPct <= 4 ? "translate-x-0" : xPct >= 96 ? "-translate-x-full" : "-translate-x-1/2";
            const compactHide = xTickIndices.length > 5 && tickPosition % 2 === 1 && tickPosition !== xTickIndices.length - 1;
            return (
              <span
                key={index}
                className={cn("absolute top-0 whitespace-nowrap leading-none", align, compactHide && "hidden sm:inline")}
                style={{ left: `${xPct}%` }}
              >
                {label(data[index])}
              </span>
            );
          })}
        </div>
      </div>

      {/* Optional Legend */}
      {showLegend && (
        <div className="flex flex-wrap items-center justify-center gap-4 pt-3 text-xs">
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: s.color }} />
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Pure CSS flex bar chart with horizontal gridlines, clean non-truncating X-axis labels, hover column highlight,
 * clickable bars, and a smooth gliding tooltip. Zero Recharts or ResizeObserver overhead during resize.
 */
export function FluidBarChart<T>({
  data,
  itemKey,
  label,
  value,
  color,
  yTicks,
  yDomain,
  formatY = (tick) => String(tick),
  yAxisWidth = 40,
  maxBarWidth = 40,
  maxXTicks = 7,
  barRadiusClass = "rounded-t-[2px]",
  showHoverCursor = true,
  dashedGrid = true,
  onSelect,
  barAriaLabel,
  renderTooltip,
  className,
  ariaLabel,
}: {
  data: readonly T[];
  itemKey: (item: T, index: number) => string;
  label: (item: T) => string;
  value: (item: T) => number;
  color: (item: T) => string;
  yTicks?: readonly number[];
  yDomain?: readonly [number, number];
  formatY?: (tick: number) => string;
  yAxisWidth?: number;
  maxBarWidth?: number;
  /** Maximum evenly spaced X-axis labels to display so dates/ranges stay full and readable instead of truncating. */
  maxXTicks?: number;
  barRadiusClass?: string;
  showHoverCursor?: boolean;
  dashedGrid?: boolean;
  onSelect?: (item: T, index: number) => void;
  barAriaLabel?: (item: T) => string;
  renderTooltip?: (item: T, index: number) => ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<TooltipState | null>(null);

  const computedMax = data.reduce((best, item) => {
    const v = value(item);
    return Number.isFinite(v) && v > best ? v : best;
  }, 0);

  const ticks = yTicks ? [...yTicks] : niceIntegerTicks(yDomain ? yDomain[1] : computedMax);
  const minY = yDomain ? yDomain[0] : (ticks[0] ?? 0);
  const maxY = yDomain ? yDomain[1] : (ticks[ticks.length - 1] ?? 1);
  const spanY = maxY - minY || 1;

  const yFor = (v: number) => {
    const clamped = Math.min(maxY, Math.max(minY, v));
    return 100 - ((clamped - minY) / spanY) * 100;
  };
  const heightPct = (v: number) => {
    const clamped = Math.min(maxY, Math.max(minY, v));
    return ((clamped - minY) / spanY) * 100;
  };

  const count = data.length;
  const xTickIndices = pickTickIndices(count, maxXTicks);
  const barCenterPct = (index: number) => (count > 0 ? ((index + 0.5) / count) * 100 : 50);

  const positionTooltip = (index: number, clientY?: number) => {
    const plot = plotRef.current;
    if (!plot) {
      setHover((previous) => ({ index, x: 0, y: TOOLTIP_PAD, glide: previous !== null }));
      return;
    }
    const rect = plot.getBoundingClientRect();
    const anchorX = (barCenterPct(index) / 100) * rect.width;
    const pointerY = clientY !== undefined ? clientY - rect.top : rect.height * 0.35;
    const tipWidth = tipRef.current?.offsetWidth || 200;
    const tipHeight = tipRef.current?.offsetHeight || 84;
    const { x, y } = computeTooltipPosition(anchorX, pointerY, rect.width, rect.height, tipWidth, tipHeight);
    setHover((previous) => ({ index, x, y, glide: previous !== null }));
  };

  const handlePlotPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (count === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(0.9999, Math.max(0, (event.clientX - rect.left) / rect.width));
    const index = Math.floor(ratio * count);
    positionTooltip(index, event.clientY);
  };

  const active = hover?.index ?? null;
  const activeItem = active !== null ? data[active] : undefined;

  return (
    <div
      role={ariaLabel && !onSelect ? "img" : undefined}
      aria-label={ariaLabel && !onSelect ? ariaLabel : undefined}
      className={cn("flex min-w-0 flex-col select-none text-xs", className)}
    >
      <div className="flex min-h-0 flex-1 pt-2 pr-3">
        {/* Y-axis labels */}
        <div
          aria-hidden="true"
          className="relative shrink-0 pr-2 text-right text-[11px] text-muted-foreground tabular-nums"
          style={{ width: yAxisWidth }}
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-2 -translate-y-1/2 leading-none"
              style={{ top: `${yFor(tick)}%` }}
            >
              {formatY(tick)}
            </span>
          ))}
        </div>

        {/* Plot canvas */}
        <div
          ref={plotRef}
          className="relative flex min-h-0 min-w-0 flex-1 items-end"
          onPointerMove={renderTooltip ? handlePlotPointer : undefined}
          onPointerEnter={renderTooltip ? handlePlotPointer : undefined}
          onPointerLeave={() => setHover(null)}
        >
          {/* Horizontal grid lines */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {ticks.map((tick) => (
              <div
                key={tick}
                className={cn(
                  "absolute inset-x-0 border-t border-border/60",
                  dashedGrid && "border-dashed",
                )}
                style={{ top: `${yFor(tick)}%` }}
              />
            ))}
          </div>

          {/* Bar columns */}
          {data.map((item, index) => {
            const pct = heightPct(value(item));
            const interactive = !!onSelect;
            const isActive = active === index;
            const bar = (
              <div
                className={cn("relative z-10 w-full transition-opacity", barRadiusClass)}
                style={{
                  height: `${pct}%`,
                  maxWidth: maxBarWidth,
                  background: color(item),
                }}
              />
            );
            return interactive ? (
              <button
                key={itemKey(item, index)}
                type="button"
                aria-label={barAriaLabel ? barAriaLabel(item) : label(item)}
                onClick={() => onSelect(item, index)}
                onPointerEnter={(event) => positionTooltip(index, event.clientY)}
                onFocus={() => positionTooltip(index)}
                onBlur={() => setHover((current) => (current?.index === index ? null : current))}
                className={cn(
                  "relative flex h-full min-w-0 flex-1 cursor-pointer items-end justify-center px-[2.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  showHoverCursor && isActive && "bg-muted/50",
                )}
              >
                {bar}
              </button>
            ) : (
              <div
                key={itemKey(item, index)}
                className={cn(
                  "relative flex h-full min-w-0 flex-1 items-end justify-center px-[2.5px]",
                  showHoverCursor && isActive && "bg-muted/50",
                )}
              >
                {bar}
              </div>
            );
          })}

          {/* Smoothly gliding tooltip */}
          {renderTooltip && hover !== null && activeItem !== undefined && (
            <div
              ref={tipRef}
              className={cn(
                "pointer-events-none absolute top-0 left-0 z-20 will-change-transform motion-reduce:transition-none",
                hover.glide && "transition-transform duration-150 ease-out",
              )}
              style={{ transform: `translate3d(${hover.x}px, ${hover.y}px, 0)` }}
            >
              {renderTooltip(activeItem, hover.index)}
            </div>
          )}
        </div>
      </div>

      {/* Evenly spaced full X-axis labels (never truncated into "Se...") */}
      <div
        aria-hidden="true"
        className="relative mt-2.5 h-4 pr-3 text-[11px] text-muted-foreground"
        style={{ paddingLeft: yAxisWidth }}
      >
        <div className="relative size-full">
          {xTickIndices.map((index, tickPosition) => {
            const centerPct = barCenterPct(index);
            const align = centerPct <= 6 ? "translate-x-0" : centerPct >= 94 ? "-translate-x-full" : "-translate-x-1/2";
            const compactHide = xTickIndices.length > 5 && tickPosition % 2 === 1 && tickPosition !== xTickIndices.length - 1;
            return (
              <span
                key={itemKey(data[index], index)}
                className={cn("absolute top-0 whitespace-nowrap leading-none", align, compactHide && "hidden sm:inline")}
                style={{ left: `${centerPct}%` }}
              >
                {label(data[index])}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
