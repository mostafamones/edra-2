import { useEffect, useState, type ReactNode } from "react";

/**
 * Shows `skeleton` only once loading has run past `delay`, so fast loads stay blank.
 * When a shown skeleton is no longer needed it fades out over the content rising in, instead of vanishing.
 * Render inside a `relative` box that also holds the content.
 */
export function LateSkeleton({ pending, skeleton, delay = 400 }: { pending: boolean; skeleton: ReactNode; delay?: number }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setLate(true), delay);
    return () => clearTimeout(timer);
  }, [pending, delay]);
  if (!late) return null;
  if (pending) return skeleton;
  return <div aria-hidden="true" className="cover-fade pointer-events-none absolute inset-x-0 top-0 z-10" onAnimationEnd={event => { if (event.target === event.currentTarget) setLate(false); }}>{skeleton}</div>;
}
