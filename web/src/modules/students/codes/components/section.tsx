import { SettingsGroup } from "@/components/shared/settings-group";
import { AcademyGate } from "@/modules/auth";

import { StudentCodesRow } from "./page";

export function StudentCodesSection() {
  return <AcademyGate>{(academy) => <SettingsGroup title="Student codes"><StudentCodesRow academy={academy} /></SettingsGroup>}</AcademyGate>;
}
