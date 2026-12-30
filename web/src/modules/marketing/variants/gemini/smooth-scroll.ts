import { useEffect } from "react";
import Lenis from "lenis";

/**
 * Enables smooth wheel scrolling via Lenis for the Gemini landing variant.
 * Automatically disabled when prefers-reduced-motion is active and cleanly destroyed on unmount.
 */
export function useSmoothScroll() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let lenis: Lenis | null = null;
    let rafId = 0;

    const stop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (lenis) {
        lenis.destroy();
        lenis = null;
      }
    };

    const start = () => {
      stop();
      if (media.matches) return;

      lenis = new Lenis({
        duration: 1.05,
        smoothWheel: true,
        autoResize: true,
      });

      const tick = (time: number) => {
        lenis?.raf(time);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    };

    start();

    const handlePreferenceChange = () => {
      if (media.matches) {
        stop();
      } else {
        start();
      }
    };

    media.addEventListener("change", handlePreferenceChange);
    return () => {
      media.removeEventListener("change", handlePreferenceChange);
      stop();
    };
  }, []);
}
