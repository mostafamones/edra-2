import type { LearningUnitsData } from "../server";
import { UNIT_STATUSES } from "../started";
import { UnitsList } from "./units-list";

export function LearningUnits({ data: { started, search, scope, view = "grid", statuses = [...UNIT_STATUSES], group = "none", fields, groups, now, academies } }: { data: LearningUnitsData }) {
  return <UnitsList started={started} search={search} scope={scope} initialView={view} initialStatuses={statuses} initialGroup={group} fields={fields} groups={groups} now={now} academies={academies} />;
}
