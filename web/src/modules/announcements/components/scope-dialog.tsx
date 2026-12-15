import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

import { fetchScope, saveScope } from "../actions";
import { announcementKeys } from "../queries";

type Item = { kind: "level" | "group"; id: string };
const keyOf = (item: Item) => `${item.kind}:${item.id}`;

/**
 * Management assigns the grades and groups an instructor may announce to, for the open academic year. A grade covers
 * its groups and students; a group covers its current students. No assignment means the instructor cannot publish.
 */
export function AnnouncementScopeDialog({ academyId, userId, member, onClose }: {
  academyId: string; userId: string; member: { userId: string; name: string } | null; onClose: () => void;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: announcementKeys.scope(userId, academyId, member?.userId ?? ""),
    queryFn: async () => { const result = await fetchScope({ academyId, userId: member!.userId }); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: member !== null, staleTime: 0, gcTime: 0,
  });
  // Local edits over the saved assignment; null until the manager changes something.
  const [edited, setEdited] = useState<Set<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const selected = edited ?? new Set((query.data?.items ?? []).map(keyOf));

  const toggle = (item: Item, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(keyOf(item)); else next.delete(keyOf(item));
    setEdited(next);
  };
  async function save() {
    if (!member || saving) return;
    setSaving(true);
    try {
      const items = [...selected].map((key) => { const [kind, ...rest] = key.split(":"); return { kind: kind as Item["kind"], id: rest.join(":") }; });
      const result = await saveScope({ academyId, userId: member.userId, items });
      if (!result.ok) { toast.error(result.message); return; }
      toast.success("Announcement audience saved");
      void client.invalidateQueries({ queryKey: announcementKeys.root(userId, academyId) });
      onClose();
    } catch {
      toast.error("Couldn’t reach Edra. Check your connection and try again.");
    } finally { setSaving(false); }
  }

  const data = query.data;
  return (
    <Dialog open={member !== null} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col sm:max-w-md">
        <DialogHeader><DialogTitle>Announcement audience · {member?.name}</DialogTitle></DialogHeader>
        <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
          {query.isPending ? <Skeleton className="h-40" />
            : query.isError ? (
              <div role="alert" className="flex items-center gap-3 text-sm text-destructive">{query.error.message}
                <Button variant="outline" size="sm" onClick={() => void query.refetch()}>Retry</Button></div>
            ) : data && data.levels.map((level) => {
              const levelOn = selected.has(keyOf({ kind: "level", id: level.id }));
              const groups = data.groups.filter((group) => group.levelId === level.id);
              return (
                <fieldset key={level.id} className="flex flex-col gap-2 border-b py-3 last:border-0">
                  <label className="flex items-center gap-2.5 text-sm font-medium">
                    <Checkbox checked={levelOn} disabled={saving} onCheckedChange={(on) => toggle({ kind: "level", id: level.id }, on === true)} />
                    {level.label}
                  </label>
                  {groups.length > 0 && (
                    <div className="flex flex-col gap-2 ps-7">
                      {groups.map((group) => (
                        <label key={group.id} className="flex items-center gap-2.5 text-sm">
                          <Checkbox checked={levelOn || selected.has(keyOf({ kind: "group", id: group.id }))} disabled={saving || levelOn}
                            onCheckedChange={(on) => toggle({ kind: "group", id: group.id }, on === true)} />
                          <span dir="auto">{group.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </fieldset>
              );
            })}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button disabled={saving || !data} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
