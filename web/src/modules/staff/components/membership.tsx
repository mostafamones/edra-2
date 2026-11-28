import Link from "@/components/shared/link";
import { ComingSoon } from "@/components/shared/coming-soon";
import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsRow } from "@/components/shared/settings-row";
import { AcademyGate } from "@/modules/auth";
import { publicHref } from "@/lib/routing";
import type { AcademyRole } from "@/modules/academies/roles";

import { ROLE_LABELS } from "../format";

/** The signed-in staff member's place in the current academy. Leaving is not built yet. */
export function MembershipPage() {
  return <AcademyGate>{(academy) => <Membership key={academy.id} slug={academy.slug} name={academy.name} role={academy.role} />}</AcademyGate>;
}

function Membership({ slug, name, role }: { slug: string; name: string; role: AcademyRole }) {
  return (
    <>
      <SettingsGroup title="Current academy">
        <SettingsRow title="Academy"><span className="text-sm">{name}</span></SettingsRow>
        <SettingsRow title="Your role"><span className="text-sm">{ROLE_LABELS[role]}</span></SettingsRow>
      </SettingsGroup>
      <ComingSoon title="Leave academy" actions={["Leave academy"]} />
      {role === "owner" && (
        <p role="note" className="px-2 text-sm text-muted-foreground">
          Transfer ownership first. <Link href={publicHref("/app/manage/ownership", slug)} className="font-medium text-primary underline-offset-4 hover:underline">Open Ownership</Link>
        </p>
      )}
    </>
  );
}
