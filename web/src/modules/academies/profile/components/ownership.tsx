import { ComingSoon } from "@/components/shared/coming-soon";
import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsRow } from "@/components/shared/settings-row";
import { Alert, AlertDescription } from "@/components/ui/alert";

import type { AcademyProfile } from "../validation";
import { DeleteAcademy } from "./delete";

/** Owner-only ownership page. `canDelete` comes from the server's role check, and deletion re-checks it on the server. */
export function AcademyOwnership({ profile }: { profile: AcademyProfile | null }) {
  if (!profile) return <Alert variant="destructive"><AlertDescription>Couldn’t load ownership.</AlertDescription></Alert>;
  if (!profile.canDelete) {
    return <Alert><AlertDescription>Only the academy Owner can open ownership.</AlertDescription></Alert>;
  }
  return (
    <>
      <SettingsGroup title="Current owner">
        <SettingsRow title={profile.name} description="Has full control of the academy."><span className="text-sm text-muted-foreground">You</span></SettingsRow>
      </SettingsGroup>
      <ComingSoon title="Transfer ownership" actions={["Transfer ownership"]} />
      <DeleteAcademy profile={profile} />
    </>
  );
}
