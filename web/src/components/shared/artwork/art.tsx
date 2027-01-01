import { useEffect, useSyncExternalStore, type ComponentProps } from "react";

import { artworkFilesReady, artworkLook, loadArtworkFiles, subscribeArtworkFiles } from "@/lib/artwork";
import { cn } from "@/lib/utils";

/**
 * An artwork on its palette gradient. `banner` anchors the art at the end side at a height that keeps the focal
 * subject inside a short banner; `tile` fills a square. Unknown artwork shows the muted fill.
 */
export function ArtworkArt({ artwork, color, variant = "banner", className, style, children, ...props }: Omit<ComponentProps<"div">, "color"> & {
  artwork: string | null | undefined; color: string | null | undefined; variant?: "banner" | "tile";
}) {
  const ready = useSyncExternalStore(subscribeArtworkFiles, artworkFilesReady, () => false);
  useEffect(() => { if (!ready) void loadArtworkFiles(); }, [ready]);
  const look = artworkLook(artwork, color);
  return (
    <div {...props} className={cn("relative isolate overflow-hidden", !look && "bg-muted", className)} style={{ ...style, background: look?.background }}>
      {look?.src && <img src={look.src} alt="" aria-hidden="true" draggable={false} loading="lazy" decoding="async"
        className={cn("pointer-events-none absolute -z-10 select-none",
          variant === "banner" ? "end-[2%] top-1/2 aspect-square h-[118%] -translate-y-1/2" : "inset-0 size-full")} />}
      {children}
    </div>
  );
}
