import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { IdentityCardIcon, Mortarboard01Icon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { noteStudents } from "./actions";
import type { NoteStudent } from "./model";

export function StudentPicker({ academyId, userId, selected, onChange }: {
  academyId: string; userId: string; selected?: NoteStudent; onChange: (value?: NoteStudent) => void;
}) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 200);
    return () => clearTimeout(timer);
  }, [text]);
  const query = useInfiniteQuery({
    queryKey: ["note-students", userId, academyId, search], enabled: !selected && text.trim() === search,
    initialPageParam: 0, queryFn: ({ pageParam }) => noteStudents({ data: { academyId, search, offset: pageParam } }),
    getNextPageParam: (last, _, offset) => last.length === 30 ? offset + 30 : undefined,
  });
  if (selected) return <StudentIdentity student={selected} change={() => onChange()} />;
  return <Command shouldFilter={false} className="h-auto bg-transparent p-0">
    <CommandInput aria-label="Select student" placeholder="Select student" maxLength={100} value={text} onValueChange={setText} />
    <CommandList className="max-h-44">
      {query.isError ? <Button variant="ghost" onClick={() => void query.refetch()}>Retry</Button>
        : query.isPending || text.trim() !== search ? <p className="p-3 text-sm">Loading…</p>
        : !query.data.pages[0].length ? <p className="p-3 text-sm">No students found</p>
        : query.data.pages.flat().map(s => <CommandItem key={s.id} value={s.id} onSelect={() => onChange(s)}>
          <span dir="auto">{s.label}</span><span className="text-xs text-muted-foreground">{[s.code,s.level,s.groupName].filter(Boolean).join(" · ")}</span>
        </CommandItem>)}
      {query.hasNextPage && <CommandItem disabled={query.isFetching} onSelect={() => void query.fetchNextPage()}>Load more</CommandItem>}
    </CommandList>
  </Command>;
}

export function StudentIdentity({ student, change }: { student: NoteStudent; change?: () => void }) {
  return <div className="flex flex-col gap-2.5">
    <div className="flex items-center justify-between gap-2">
      <h3 dir="auto" className="font-heading text-lg font-semibold leading-tight wrap-anywhere">{student.label}</h3>
      {change && <Button variant="outline" size="xs" onClick={change}>Change</Button>}
    </div>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {([[IdentityCardIcon, student.code], [Mortarboard01Icon, student.level], [UserGroupIcon, student.groupName]] as const).map(([icon, text], index) =>
        text && <span key={index} className="flex items-center gap-1.5"><HugeiconsIcon icon={icon} strokeWidth={1.5} size={16} aria-hidden="true" />{text}</span>)}
    </div>
  </div>;
}
