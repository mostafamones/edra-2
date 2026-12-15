import { useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { createClient } from "@/lib/supabase/client";
import type { AcademyEntry } from "@/modules/academies";
import { useAcademyScope } from "@/modules/auth";
import { RecordLabels, labelsQueryKey } from "@/modules/labels";
import { setAssessmentLabel } from "../labels";
import { assessmentsRootKey } from "../queries";
import type { AssessmentType } from "../types";

export function AssessmentRecordLabels({ academy, type, id, compact }: { academy: AcademyEntry; type: AssessmentType; id: string; compact?: boolean }) {
  const academyId = academy.id;
  const cache = useQueryClient();
  const current = useAcademyScope();
  const pending = useRef(new Set<string>());
  const root = assessmentsRootKey(academyId);
  const queryKey = [...root, "labels", type, id];
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const db = createClient();
      const { data, error } = type === "exam"
        ? await db.from("exam_labels").select("label_id").match({ academy_id: academyId, exam_id: id })
        : await db.from("assignment_labels").select("label_id").match({ academy_id: academyId, assignment_id: id });
      if (error) throw error;
      return data.map(row => row.label_id);
    },
  });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey });
    void cache.invalidateQueries({ queryKey: [...root, "list"] });
  };
  async function apply(labelId: string, applied: boolean) {
    if (pending.current.has(labelId)) return;
    pending.current.add(labelId);
    const show = (on: boolean) => cache.setQueryData<string[]>(queryKey, ids => {
      const others = ids?.filter(value => value !== labelId) ?? [];
      return on ? [...others, labelId] : others;
    });
    try {
      await cache.cancelQueries({ queryKey });
      show(applied);
      const result = await setAssessmentLabel({ academyId, assessmentId: id, type, labelId, applied });
      if (!result.ok) {
        show(!applied);
        if (result.code === "label_not_found") void cache.invalidateQueries({ queryKey: labelsQueryKey(academyId, "assessments") });
        if (current(academyId)) toast.error(result.message);
      }
    } catch {
      show(!applied);
      if (current(academyId)) toast.error("Couldn’t save labels. Try again.");
    } finally {
      pending.current.delete(labelId);
      if (!pending.current.size) refresh();
    }
  }
  if (query.isPending) return <Skeleton className="h-5 w-16" />;
  if (!query.data) return <Button variant="ghost" size="xs" onClick={() => void query.refetch()}>Retry labels</Button>;
  return <RecordLabels academy={academy} domain="assessments" compact={compact} labelIds={query.data} onApply={apply} onChanged={refresh} />;
}
