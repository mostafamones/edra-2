import { IconLoader, IconPhotoOff } from "@/components/shared/icons";

import { cn } from "@/lib/utils";
import { useImageUrl } from "./context";

/** Thumbnails of the images a prompt or choice owns, in order; each opens the viewer, and a failed one retries. */
export function ImageThumbs({ ids, onOpen, className }: { ids: readonly string[]; onOpen: (index: number) => void; className?: string }) {
  if (ids.length === 0) return null;
  return (
    <ul aria-label="Images" className={cn("flex flex-wrap gap-2", className)}>
      {ids.map((id, index) => <li key={`${id}-${index}`}><Thumb id={id} number={index + 1} onOpen={() => onOpen(index)} /></li>)}
    </ul>
  );
}

function Thumb({ id, number, onOpen }: { id: string; number: number; onOpen: () => void }) {
  const { url, loading, failed, retry } = useImageUrl(id);
  const broken = !loading && (failed || !url);
  return (
    <button type="button" onClick={broken ? retry : onOpen}
      aria-label={loading ? `Image ${number}, loading` : broken ? `Image ${number} is unavailable, try again` : `Open image ${number}`}
      className={cn(
        "flex size-16 items-center justify-center overflow-hidden rounded-md border bg-muted/40 text-muted-foreground outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        broken && "border-destructive/60 text-destructive",
      )}>
      {loading ? <IconLoader className="size-4 animate-spin" /> : broken ? <IconPhotoOff className="size-4" />
        : <img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />}
    </button>
  );
}

/** Full-size readable figures for student questions and choices; clicking opens the lightbox viewer. */
export function ImageFigures({ ids, onOpen, className }: { ids: readonly string[]; onOpen: (index: number) => void; className?: string }) {
  if (ids.length === 0) return null;
  return (
    <ul aria-label="Images" className={cn("flex flex-col items-start gap-3", className)}>
      {ids.map((id, index) => <li key={`${id}-${index}`} className="max-w-full"><Figure id={id} number={index + 1} onOpen={() => onOpen(index)} /></li>)}
    </ul>
  );
}

function Figure({ id, number, onOpen }: { id: string; number: number; onOpen: () => void }) {
  const { url, loading, failed, retry } = useImageUrl(id);
  const broken = !loading && (failed || !url);
  return (
    <button type="button" data-image-id={id} onClick={broken ? retry : onOpen}
      aria-label={loading ? `Image ${number}, loading` : broken ? `Image ${number} is unavailable, try again` : `Open image ${number}`}
      className={cn(
        "group block max-w-full overflow-hidden rounded-lg border bg-muted/20 text-muted-foreground outline-none transition-colors hover:border-foreground/25 focus-visible:ring-3 focus-visible:ring-ring/50",
        (loading || broken) && "flex h-36 w-56 items-center justify-center",
        broken && "border-destructive/60 text-destructive",
      )}>
      {loading ? <IconLoader className="size-5 animate-spin" /> : broken ? <IconPhotoOff className="size-5" />
        : <img src={url} alt={`Image ${number}`} loading="lazy" decoding="async" className="block max-h-[26rem] w-auto max-w-full object-contain" />}
    </button>
  );
}
