import { HugeiconsIcon } from "@hugeicons/react";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { findArtwork } from "@/lib/artwork";
import { RECORD_KIND_ICONS, UNAVAILABLE_RECORD_ICON, recordAvailable } from "../records";
import type { ConcernLink } from "../validation";

export function RecordIcon({ record }: { record: ConcernLink }) {
  const available = recordAvailable(record);
  const artwork = available && record.kind === "content_lesson" && findArtwork(record.artwork);
  if (artwork) return <ArtworkArt variant="tile" className="size-8 shrink-0 rounded-md" artwork={artwork.id} color={record.artworkColor} aria-hidden="true" />;
  return <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
    <HugeiconsIcon icon={available ? RECORD_KIND_ICONS[record.kind] : UNAVAILABLE_RECORD_ICON} strokeWidth={1.5} className="size-4" aria-hidden="true" />
  </span>;
}
