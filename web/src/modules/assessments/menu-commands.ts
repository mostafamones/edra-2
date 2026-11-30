import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import type { StructuredCommand } from "@/lib/commands";
import type { AcademyEntry } from "@/modules/academies";
import { loadYears } from "@/modules/assignments";
import { DEFAULT_PARAMS } from "./params";
import { assessmentsRootKey, loadAssessments } from "./queries";
import { TYPE_LABELS, type AssessmentListItem } from "./types";

/** `/mark <assessment>` for the search menu: the open year's unarchived assessments, newest first. */
export function useMarkMenuCommands(academy: AcademyEntry | null, enabled: boolean, onMark: (item: AssessmentListItem) => void): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const years = useQuery({ queryKey: [...assessmentsRootKey(academyId), "years"], queryFn: () => loadYears(academyId), enabled: enabled && !!academy });
  const year = years.data?.find(option => option.open)?.id;
  // shortcut: the newest 96 only; search the server by title if academies outgrow that.
  const list = useQuery({ queryKey: [...assessmentsRootKey(academyId), "menu", year], enabled: enabled && !!academy && !!year,
    queryFn: () => loadAssessments(academyId, { ...DEFAULT_PARAMS, year: year ?? "", pageSize: 96 }, 0) });

  return useMemo(() => {
    if (!academy) return [];
    const items = list.data?.items;
    return [{
      id: "mark", name: "mark", title: "Mark an assignment, quiz or exam", keywords: "mark grade score assignment quiz exam", submitLabel: "Open marking", instant: true,
      args: [{ name: "assessment", label: "Assessment", kind: "choice", choices: () => items?.map(item => ({ value: `${item.type}:${item.id}`, label: item.title, detail: TYPE_LABELS[item.type] })) }],
      run: async values => {
        const item = items?.find(entry => `${entry.type}:${entry.id}` === values.assessment);
        return item ? { ok: true, after: () => onMark(item) } : { ok: false, message: "This assessment is no longer available." };
      },
    } satisfies StructuredCommand];
  }, [academy, list.data, onMark]);
}
