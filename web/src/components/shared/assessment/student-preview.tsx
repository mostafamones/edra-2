import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { IconEye } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/**
 * Review's read-only student preview. The student layout renders at this browser's real viewport size, so
 * breakpoints and wrapping are the ones a student sees, then the whole page is scaled uniformly to fit the
 * modal. Content comes from the module, built from student-facing data only. Nothing here starts an attempt,
 * a timer, fullscreen or departure tracking, and nothing is saved: choices made in the preview stay local.
 */
export function StudentPreview({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button type="button" variant="ghost" size="sm" aria-label="Student preview"><IconEye /><span className="hidden md:inline">Student preview</span></Button></DialogTrigger>
      <DialogContent className="flex max-h-[85svh] w-[calc(100%-2rem)] flex-col gap-3 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Student preview</DialogTitle>
          <DialogDescription className="sr-only">The student view of this assessment, scaled to fit. Nothing is saved.</DialogDescription>
        </DialogHeader>
        {open && <ScaledViewport>{children}</ScaledViewport>}
      </DialogContent>
    </Dialog>
  );
}

/** The 16:9 viewport a student page lays out in, capped at a readable desktop width. */
const viewport = () => {
  const width = Math.min(1280, Math.max(360, window.innerWidth));
  return { width, height: Math.round((width * 9) / 16) };
};

export function ScaledViewport({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(viewport);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const onResize = () => setSize(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const fit = () => setScale(Math.min(element.clientWidth / size.width, element.clientHeight / size.height, 1));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [size]);
  return (
    <div ref={box} className="flex aspect-video w-full max-h-[calc(85svh-6rem)] items-center justify-center overflow-hidden rounded-md border bg-muted/30">
      <div style={{ width: size.width * scale, height: size.height * scale }} className="overflow-hidden">
        <div data-testid="student-viewport" style={{ width: size.width, height: size.height, transform: `scale(${scale})`, transformOrigin: "top left" }}
          className="overflow-y-auto bg-background text-foreground">
          {children}
        </div>
      </div>
    </div>
  );
}
