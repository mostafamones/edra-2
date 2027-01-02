import { useEffect } from "react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

/** Smooth, inertial page scrolling with in-page anchors. Turns itself off when the visitor prefers reduced motion. */
export function useSmoothScroll() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let lenis: Lenis | undefined;

    function sync() {
      lenis?.destroy();
      lenis = reduce.matches ? undefined : new Lenis({
        autoRaf: true,
        anchors: { offset: -72 },
        lerp: 0.09,
        // The nav's shared menu panel and locked overlays scroll natively.
        prevent: node => node.hasAttribute("data-scroll-locked") || node.dataset.slot === "navigation-menu-viewport",
      });
    }

    sync();
    reduce.addEventListener("change", sync);
    return () => {
      reduce.removeEventListener("change", sync);
      lenis?.destroy();
    };
  }, []);
}
