import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Edit02Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { ArtworkColors } from "@/components/shared/artwork/colors";
import { ArtworkGrid } from "@/components/shared/artwork/grid";
import { ARTWORK_SUBJECTS, ARTWORKS, findArtwork, type ArtworkId } from "@/lib/artwork";

export type BannerValue = { artwork: ArtworkId; color: string | null };

const ALL = "all";

/**
 * The Banner field: the current banner as a button that opens the picker. The dialog keeps its own draft, shown in
 * `preview`; Done hands it to the form (which then shows the unsaved bar), Cancel drops it.
 */
export function BannerPicker({ value, onChange, disabled, preview }: {
  value: BannerValue; onChange: (value: BannerValue) => void; disabled: boolean;
  preview: (draft: BannerValue) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [subject, setSubject] = useState(ALL);
  const items = subject === ALL ? ARTWORKS : ARTWORKS.filter(artwork => artwork.subject === subject);
  const title = findArtwork(value.artwork)?.title ?? "Banner";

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
      <Tooltip delayDuration={500}>
        <TooltipTrigger asChild>
          <button type="button" disabled={disabled} onClick={show} aria-label={`Banner: ${title}`}
            className="group/banner block h-18 w-full overflow-hidden rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50">
            <ArtworkArt artwork={value.artwork} color={value.color} className="flex size-full items-center ps-3">
              <span className="flex h-7 items-center gap-1.5 rounded-full bg-white/15 px-2.5 text-xs font-medium text-white opacity-0 backdrop-blur-sm transition-opacity group-hover/banner:opacity-100 group-focus-visible/banner:opacity-100 pointer-coarse:opacity-100">
                <HugeiconsIcon icon={Edit02Icon} strokeWidth={1.5} className="size-3.5" />Change
              </span>
            </ArtworkArt>
          </button>
        </TooltipTrigger>
        <TooltipContent>Change banner</TooltipContent>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}
          // Scrolls to the chosen banner once the grid has laid out.
          onOpenAutoFocus={event => { event.preventDefault(); requestAnimationFrame(() => (document.querySelector("[data-banner-grid] [aria-checked=true]") as HTMLElement | null)?.focus()); }}
          className="flex max-h-[min(46rem,calc(100dvh-2rem))] flex-col gap-4 p-0 sm:max-w-5xl">
          <DialogHeader className="px-5 pt-5"><DialogTitle>Banner</DialogTitle></DialogHeader>
          <Tabs value={subject} onValueChange={setSubject} className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5">
              <TabsList className="max-w-full overflow-x-auto">
                <TabsTrigger value={ALL}>All</TabsTrigger>
                {ARTWORK_SUBJECTS.map(option => <TabsTrigger key={option.id} value={option.id}>{option.name}</TabsTrigger>)}
              </TabsList>
              <ArtworkColors value={draft.color} artwork={draft.artwork} onChange={color => setDraft(current => ({ ...current, color }))} />
            </div>
            <div className="grid min-h-0 flex-1 gap-4 px-5 md:grid-cols-[20rem_minmax(0,1fr)]">
              <div className="max-md:hidden">{preview(draft)}</div>
              <TabsContent value={subject} className="-m-1 min-h-0 overflow-y-auto pb-4" data-banner-grid="">
                <ArtworkGrid variant="banner" items={items} value={draft.artwork} color={draft.color} onCommit={done}
                  onSelect={artwork => artwork && setDraft(current => ({ ...current, artwork: artwork as ArtworkId }))} />
              </TabsContent>
            </div>
          </Tabs>
          <DialogFooter className="border-t px-5 py-3.5">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" onClick={done}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
