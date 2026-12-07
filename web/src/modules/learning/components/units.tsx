import type { LearningUnitsData } from "../server";
import { listStatuses } from "../started";
import { UnitsList } from "./units-list";

export function LearningUnits({ data: { started, search, scope, view = "grid", statuses = [...listStatuses(started)], group = "none", fields, groups, now, academies } }: { data: LearningUnitsData }) {
  return <UnitsList started={started} search={search} scope={scope} initialView={view} initialStatuses={statuses} initialGroup={group} fields={fields} groups={groups} now={now} academies={academies} />;
}
