import { SectionHeader } from "@/components/shared/section-header";
import { SettingsGroup } from "@/components/shared/settings-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/** An unbuilt settings section. Actions are visibly disabled and submit nothing; no state is invented. */
export function ComingSoon({ title, id, actions = [] }: { title: string; id?: string; actions?: readonly string[] }) {
  const status = <Badge variant="secondary">Coming soon</Badge>;
  return (
    <div id={id} className="scroll-mt-6">
      {actions.length ? (
        <SettingsGroup title={title} action={status}>
          {actions.map((action) => (
            <div key={action} className="flex min-h-16 items-center px-6 py-5">
              <Button type="button" variant="outline" size="sm" disabled aria-disabled="true">{action}</Button>
            </div>
          ))}
        </SettingsGroup>
      ) : (
        <SectionHeader as="h2" size="base" title={title} action={status} />
      )}
    </div>
  );
}
