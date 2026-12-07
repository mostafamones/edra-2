import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { LabelFilter, type Label } from "@/modules/labels";
import type { LessonField } from "../fields";
import { DEFAULT_LESSON_VIEW, STATE_LABELS, LESSON_STATUSES, type LessonView } from "../types";

const GROUPS = { none: "No grouping", program: "Program", status: "Status", field: "Field" };
const SORTS = { created: "Recently created", updated: "Recently updated", title: "Title" };
const SELECT = "h-8 w-full min-w-0 border-transparent bg-muted/60 shadow-none hover:bg-muted dark:bg-muted/40 dark:hover:bg-muted";

/** Whether the view differs from the default. */
export const viewChanged = (view: LessonView) => view.group !== DEFAULT_LESSON_VIEW.group || view.sort !== DEFAULT_LESSON_VIEW.sort || view.statuses.length !== LESSON_STATUSES.length || view.labels.length > 0 || view.unlabeled || view.fields.length > 0;

/** How the library arranges its cards: grouping, order, lesson fields, labels and, where a tab spans several, the statuses shown. A toolbar popover panel. */
export function LessonViewPanel({ view, showStatuses, labels, fields, onChange }: { view: LessonView; showStatuses: boolean; labels: readonly Label[]; fields: readonly LessonField[]; onChange: (view: LessonView) => void }) {
  const changed = viewChanged(view);
  const selects = [
    { key: "group", id: "lesson-view-group", label: "Group by", options: Object.entries(GROUPS).filter(([value]) => value !== "field" || fields.length > 0) },
    { key: "sort", id: "lesson-view-sort", label: "Order", options: Object.entries(SORTS) },
  ] as const;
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
    <FieldGroup className="gap-2">
      {selects.map((field) => (
        <Field key={field.key} orientation="horizontal" className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3">
          <FieldLabel htmlFor={field.id} className="text-xs text-muted-foreground">{field.label}</FieldLabel>
          <Select value={view[field.key]} onValueChange={(value) => onChange({ ...view, [field.key]: value })}>
            <SelectTrigger id={field.id} className={SELECT}><SelectValue /></SelectTrigger>
            <SelectContent>{field.options.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      ))}
    </FieldGroup>
    {showStatuses && (
      <>
        <Separator />
        <ToggleBadgeGroup legend="Status">
          {LESSON_STATUSES.map((status) => {
            const pressed = view.statuses.includes(status);
            return <ToggleBadge key={status} pressed={pressed} onClick={() => onChange({ ...view, statuses: LESSON_STATUSES.filter((item) => item === status ? !pressed : view.statuses.includes(item)) })}>{STATE_LABELS[status]}</ToggleBadge>;
          })}
        </ToggleBadgeGroup>
          </>
        )}
        {fields.length > 0 && (
          <>
            <Separator />
            <ToggleBadgeGroup legend="Field">
              {fields.map((field) => {
                const pressed = view.fields.includes(field.id);
                return <ToggleBadge key={field.id} pressed={pressed} onClick={() => onChange({ ...view, fields: pressed ? view.fields.filter((id) => id !== field.id) : [...view.fields, field.id] })}>{field.name}</ToggleBadge>;
              })}
            </ToggleBadgeGroup>
          </>
        )}
        {labels.length > 0 && (
          <>
            <Separator />
            <LabelFilter options={labels} labels={view.labels} unlabeled={view.unlabeled} onChange={(selection) => onChange({ ...view, ...selection })} />
          </>
        )}
    </>
  );
}
