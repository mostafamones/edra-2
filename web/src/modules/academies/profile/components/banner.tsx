import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Edit02Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ArtworkColors } from "@/components/shared/artwork/colors";
import { ArtworkGrid } from "@/components/shared/artwork/grid";
import { Segmented } from "@/components/shared/segmented";
import { ARTWORK_SUBJECTS, ARTWORKS, type ArtworkId } from "@/lib/artwork";

export type BannerValue = { artwork: ArtworkId; color: string | null };

const ALL = "all";
const SUBJECTS = [{ value: ALL, label: "All" }, ...ARTWORK_SUBJECTS.map(option => ({ value: option.id as string, label: option.name }))];

/** Five and a half rows of 4rem banners with 0.5rem gaps, plus the grid's padding: the half row shows there is more. */
const GRID_HEIGHT = "h-[24.75rem] max-h-[calc(100dvh-16rem)]";

/**
 * A button covering the banner that opens the picker, with a Change banner label on hover. The dialog keeps its own draft, shown
 * in `preview`; Done hands it to the form (which then shows the unsaved bar), Cancel drops it.
 */
export function BannerPicker({ value, onChange, disabled, preview }: {
  value: BannerValue; onChange: (value: BannerValue) => void; disabled: boolean;
  preview: (draft: BannerValue) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [subject, setSubject] = useState(ALL);
  const items = subject === ALL ? ARTWORKS : ARTWORKS.filter(artwork => artwork.subject === subject);

  function show() {
    setDraft(value);
    setSubject(ALL);
    setOpen(true);
  }
  function done() {
    onChange(draft);
    setOpen(false);
  }

  return (
    <>
      <button type="button" disabled={disabled} onClick={show} aria-label="Change banner"
        className="group/change absolute inset-0 flex items-start justify-start p-3 outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-white/50 disabled:pointer-events-none">
        <span className="flex h-7 items-center gap-1.5 rounded-full bg-black/25 px-2.5 text-xs font-medium text-white opacity-0 backdrop-blur-sm transition-[opacity,background-color] group-hover/change:bg-black/35 group-hover/change:opacity-100 group-focus-visible/change:opacity-100 pointer-coarse:opacity-100">
          <HugeiconsIcon icon={Edit02Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />Change banner
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}
          // Scrolls to the chosen banner once the grid has laid out.
          onOpenAutoFocus={event => { event.preventDefault(); requestAnimationFrame(() => (document.querySelector("[data-banner-grid] [aria-checked=true]") as HTMLElement | null)?.focus()); }}
          className="flex max-h-[min(46rem,calc(100dvh-2rem))] flex-col gap-4 p-0 sm:max-w-5xl">
          <DialogHeader className="px-5 pt-5"><DialogTitle>Banner</DialogTitle></DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5">
            <div className="max-w-full overflow-x-auto">
              <Segmented label="Subject" value={subject} onChange={setSubject} options={SUBJECTS} />
            </div>
            <ArtworkColors value={draft.color} artwork={draft.artwork} onChange={color => setDraft(current => ({ ...current, color }))} />
          </div>
          <div className="grid items-start gap-4 px-5 pb-1 md:grid-cols-[20rem_minmax(0,1fr)]">
            <div className="max-md:hidden">{preview(draft)}</div>
            {/* A fixed height, so switching subjects never resizes the dialog. */}
            <div className={`-m-1 overflow-y-auto overscroll-contain ${GRID_HEIGHT}`} data-banner-grid="">
              <ArtworkGrid variant="banner" items={items} value={draft.artwork} color={draft.color} onCommit={done}
                onSelect={artwork => artwork && setDraft(current => ({ ...current, artwork: artwork as ArtworkId }))} />
            </div>
          </div>
          <DialogFooter className="border-t px-5 py-3.5">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" onClick={done}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
