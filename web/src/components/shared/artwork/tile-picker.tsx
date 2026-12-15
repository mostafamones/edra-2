import { useRef, useState, type ReactNode } from "react";

import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ARTWORK_SUBJECTS, ARTWORKS, findArtwork } from "@/lib/artwork";

import { ArtworkColors } from "./colors";
import { ArtworkGrid } from "./grid";

export type ArtworkChoice = { artwork: string | null; color: string | null };

const ALL = "all";

/**
 * A compact artwork popover for small surfaces such as curriculum sections: subject, color and a grid of square
 * tiles, with None first. Picking a tile applies it and closes; color changes apply and keep the popover open.
 */
export function ArtworkTilePicker({ value, onChange, open, onOpenChange, noneLabel, anchorClassName = "flex shrink-0", children }: {
  value: ArtworkChoice; onChange: (value: ArtworkChoice) => void; open: boolean; onOpenChange: (open: boolean) => void;
  /** The first choice, which clears the artwork; "None" by default. */
  noneLabel?: string;
  /** Classes for the element the popover is placed against. */
  anchorClassName?: string;
  /** What the popover is placed against. It opens only through `open`, so a trigger inside toggles that itself. */
  children: ReactNode;
}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [subject, setSubject] = useState<string>(ALL);
  // Each opening starts on the current artwork's subject.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSubject(findArtwork(value.artwork)?.subject ?? ALL);
  }
  const items = subject === ALL ? ARTWORKS : ARTWORKS.filter(artwork => artwork.subject === subject);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild><span ref={anchor} className={anchorClassName}>{children}</span></PopoverAnchor>
      <PopoverContent align="start" className="w-84 gap-2 p-2"
        // A trigger inside the anchor toggles the popover itself.
        onInteractOutside={event => { if (anchor.current?.contains(event.target as Node)) event.preventDefault(); }}>
        <div className="flex items-center justify-between gap-2">
          <Select value={subject} onValueChange={setSubject}>
            <SelectTrigger size="sm" aria-label="Subject" className="min-w-32"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All subjects</SelectItem>
              {ARTWORK_SUBJECTS.map(option => <SelectItem key={option.id} value={option.id}>{option.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <ArtworkColors size="sm" value={value.color} artwork={value.artwork} disabled={!value.artwork}
            onChange={color => onChange({ ...value, color })} />
        </div>
        <ArtworkGrid variant="tile" none noneLabel={noneLabel} items={items} value={value.artwork} color={value.color} className="max-h-60 overflow-y-auto"
          onSelect={artwork => { onChange({ artwork, color: artwork ? value.color : null }); onOpenChange(false); }} />
      </PopoverContent>
    </Popover>
  );
}
