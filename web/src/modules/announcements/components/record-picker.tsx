import { useState, type ReactNode } from "react";

import { RecordSearch } from "@/components/shared/records/search";
import type { RecordLink } from "@/components/shared/records/model";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { useRecordOptions } from "../queries";

/** The composer's attach popover: the shared record search over records an announcement can reference. */
export function AnnouncementRecordPicker({ userId, academyId, chosen, onPick, children, exclude }: {
  userId: string; academyId: string; chosen: RecordLink[]; onPick: (record: RecordLink) => void;
  exclude?: (item: RecordLink) => boolean;
  /** The trigger (a PopoverTrigger child). */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRecordOptions(userId, academyId, query, open);
  const hidden = exclude ? search.data?.pages.flatMap(page => page.items.filter(exclude)) ?? [] : [];
  return (
    <Popover open={open} onOpenChange={(value) => { setOpen(value); if (!value) setQuery(""); }}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-96 max-w-[calc(100vw-2rem)] p-0" align="start" side="top">
        <RecordSearch query={query} onQueryChange={setQuery} search={search} chosen={[...chosen, ...hidden]}
          onPick={(record) => { setOpen(false); setQuery(""); onPick(record); }} />
      </PopoverContent>
    </Popover>
  );
}
