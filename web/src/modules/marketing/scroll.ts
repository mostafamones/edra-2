import { useEffect } from "react";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

export function useLandingScroll() {
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let lenis: Lenis | undefined;

    function sync() {
      lenis?.destroy();
      lenis = preference.matches ? undefined : new Lenis({
        autoRaf: true,
        anchors: true,
        lerp: 0.095,
        prevent: node => node.hasAttribute("data-scroll-locked") || node.dataset.slot === "navigation-menu-viewport",
      });
    }

    sync();
    preference.addEventListener("change", sync);
    return () => {
      preference.removeEventListener("change", sync);
      lenis?.destroy();
    };
  }, []);
}
