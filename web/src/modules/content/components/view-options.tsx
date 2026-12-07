
import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { Separator } from "@/components/ui/separator";
import { LabelFilter, type Label } from "@/modules/labels";
import { STATE_LABELS, LESSON_STATUSES, type LessonView } from "../types";

/** Whether the view differs from the default. */
export const viewChanged = (view: LessonView) => view.statuses.length !== LESSON_STATUSES.length || view.labels.length > 0 || view.unlabeled;

/** Which curriculum lessons show: labels and, where a tab spans several, the statuses. A section of the Filters panel. */
export function LessonViewPanel({ view, showStatuses, labels, onChange }: { view: LessonView; showStatuses: boolean; labels: readonly Label[]; onChange: (view: LessonView) => void }) {
  return (
    <>
    {showStatuses && (
      <>
        <ToggleBadgeGroup legend="Status">
          {LESSON_STATUSES.map((status) => {
            const pressed = view.statuses.includes(status);
            return <ToggleBadge key={status} pressed={pressed} onClick={() => onChange({ ...view, statuses: LESSON_STATUSES.filter((item) => item === status ? !pressed : view.statuses.includes(item)) })}>{STATE_LABELS[status]}</ToggleBadge>;
          })}
        </ToggleBadgeGroup>
          </>
        )}
        {labels.length > 0 && (
          <>
            {showStatuses && <Separator />}
            <LabelFilter options={labels} labels={view.labels} unlabeled={view.unlabeled} onChange={(selection) => onChange({ ...view, ...selection })} />
          </>
        )}
    </>
  );
}
