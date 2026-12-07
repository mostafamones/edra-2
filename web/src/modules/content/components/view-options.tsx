import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { LabelFilter, type Label } from "@/modules/labels";
import { DEFAULT_LESSON_VIEW, STATE_LABELS, LESSON_STATUSES, type LessonView } from "../types";

/** Whether the view differs from the default. */
export const viewChanged = (view: LessonView) => view.statuses.length !== LESSON_STATUSES.length || view.labels.length > 0 || view.unlabeled;

/** Which curriculum lessons show: labels and, where a tab spans several, the statuses. A toolbar popover panel. */
export function LessonViewPanel({ view, showStatuses, labels, onChange }: { view: LessonView; showStatuses: boolean; labels: readonly Label[]; onChange: (view: LessonView) => void }) {
  const changed = viewChanged(view);
  return (
    <>
    <div className="mb-1 flex min-h-7 items-center justify-between">
      <p className="font-heading text-sm font-semibold">View options</p>
      {changed && (
        <Button variant="ghost" size="sm" className="-mr-2 h-7 text-muted-foreground"
          onClick={(event) => {
            // The button is about to disappear; keep focus inside the panel.
            event.currentTarget.closest<HTMLElement>("[data-slot=popover-content]")?.focus();
            onChange(DEFAULT_LESSON_VIEW);
          }}>
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />Reset
        </Button>
      )}
    </div>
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
