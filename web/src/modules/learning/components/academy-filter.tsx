import { usePathname, useRouter, useSearchParams } from "@/lib/navigation";

import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { StudentAcademyAccess } from "@/modules/students";
import { isFieldGroup } from "../params";

const ALL = "all";
const ACCESS: Record<Exclude<StudentAcademyAccess, "active">, string> = {
  not_started: "Learning hasn’t started",
  no_current_year: "Not joined this year",
  suspended: "Online access suspended",
};
// Item-specific values that belong to one academy's view, including its lesson field filters.
const RESET = ["academy", "page", "lesson", "fields"];

type Academy = { slug: string; name: string; access?: StudentAcademyAccess };

/**
 * The page header's academy filter (`?academy=`) and the state of the shown academies when it limits what the student can do.
 * Changing it restarts paging and drops item filters; `query` replaces the URL's other values when the page keeps them locally.
 * With `onChange` the page filters in the browser: the filter only reports the choice, laid out for the site header.
 */
export function AcademyFilter({ academies, value, query, onChange }: { academies: Academy[]; value?: string; query?: Record<string, string>; onChange?: (slug: string | undefined) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const select = (next: string) => {
    if (onChange) return onChange(next === ALL ? undefined : next);
    const params = new URLSearchParams(query ?? searchParams);
    for (const key of RESET) params.delete(key);
    // Grouping by a lesson field belongs to the previous academy too.
    if (isFieldGroup(params.get("group") ?? "")) params.delete("group");
    if (next !== ALL) params.set("academy", next);
    router.push(params.size ? `${pathname}?${params}` : pathname);
  };
  const shown = value ? academies.filter((academy) => academy.slug === value) : academies;
  const limited = shown.filter((academy) => academy.access && academy.access !== "active");
  if (academies.length < 2 && !limited.length) return null;
  return (
    <div className={onChange ? "flex items-center gap-2" : "flex w-full flex-col gap-2 sm:w-auto sm:items-end"}>
      {academies.length > 1 && (
        <Select value={value ?? ALL} onValueChange={select}>
          <SelectTrigger aria-label="Academy" className={onChange ? "w-40 sm:w-56" : "w-full sm:w-56"}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All academies</SelectItem>
            {academies.map((academy) => <SelectItem key={academy.slug} value={academy.slug}>{academy.name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {limited.length > 0 && (
        <ul aria-label="Academy status" className={onChange ? "hidden gap-1.5 md:flex" : "flex flex-wrap gap-1.5 sm:justify-end"}>
          {limited.map((academy) => (
            <li key={academy.slug}><Badge variant="outline">{!value && academies.length > 1 ? `${academy.name}: ` : ""}{ACCESS[academy.access as keyof typeof ACCESS]}</Badge></li>
          ))}
        </ul>
      )}
    </div>
  );
}
