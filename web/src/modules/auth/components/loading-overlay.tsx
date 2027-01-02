import { useEffect, useState } from "react";
import { EdraMark } from "@/components/shared/edra-mark";

import { Progress } from "@/components/ui/progress";

/** Shown while the browser verifies its session. */
export function AuthLoadingOverlay() {
  const [progress, setProgress] = useState(13);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setProgress((current) => Math.min(current + Math.max(2, (90 - current) / 8), 90));
    }, 250);

    return () => window.clearInterval(timer);
  }, []);

  return (
    <div
      role="status"
      aria-label="Loading your academy"
      className="fixed inset-0 z-50 flex min-h-screen w-screen flex-col items-center justify-center gap-4 bg-background"
    >
      <div className="flex flex-col items-center gap-2 font-medium">
        <EdraMark className="size-10 animate-pulse" />
        <h1 className="animate-pulse text-2xl font-semibold">Edra Academy</h1>
      </div>
      <Progress value={progress} className="h-0.5 w-[min(25rem,calc(100vw-3rem))] rounded-full bg-muted" />
    </div>
  );
}
