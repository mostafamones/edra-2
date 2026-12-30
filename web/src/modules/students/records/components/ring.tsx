const RADIUS = 39;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** A measured fraction, not a loading indicator. The center always states its meaning. */
export function MetricRing({ value, total, label, display }: { value: number; total: number; label: string; display: string }) {
  const fraction = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  return (
    <div className="relative size-24 shrink-0" role="img" aria-label={label}>
      <svg viewBox="0 0 96 96" className="size-24 -rotate-90" aria-hidden="true">
        <circle cx="48" cy="48" r={RADIUS} fill="none" stroke="var(--muted)" strokeWidth="8" />
        {fraction > 0 && (
          <circle
            cx="48"
            cy="48"
            r={RADIUS}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="8"
            strokeDasharray={`${fraction * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          />
        )}
      </svg>
      <span className="pointer-events-none absolute inset-0 grid place-items-center text-lg font-semibold tabular-nums">{display}</span>
    </div>
  );
}
