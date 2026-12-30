import { useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConsentFailure, ConsentHeader, ConsentList, TerminalMark } from "@/modules/auth/components/consent";
import { loadDevCliConsent } from "../-functions/dev-cli";

// Developer data CLI consent (docs/technical/dev-data-cli.md). Local development app only.
export const Route = createFileRoute("/auth/dev-cli")({
  loaderDeps: ({ search }) => search,
  loader: async ({ location }) => {
    const result = await loadDevCliConsent({ data: { query: location.searchStr } });
    if (result.status === "sign-in") throw redirect({ to: "/auth/login", search: { next: location.pathname + location.searchStr } });
    return result;
  },
  head: () => ({ meta: [{ title: "Connect developer CLI · Edra" }, { name: "referrer", content: "strict-origin" }, { name: "robots", content: "noindex" }] }),
  component: Consent,
});

const FAILURES = { unavailable: "The developer CLI is unavailable.", invalid: "This sign-in request is invalid.", forbidden: "This account cannot use the developer CLI.", "sign-in": "Sign in to continue." } as const;

function Consent() {
  const result = Route.useLoaderData();
  // Selection order is kept: the first selected academy is the CLI's default.
  const [runs, setRuns] = useState<string[]>([]);
  if (result.status !== "ready") return <ConsentFailure message={FAILURES[result.status]} />;
  const toggle = (id: string, checked: boolean) => setRuns((current) => checked ? [...current.filter((run) => run !== id), id] : current.filter((run) => run !== id));
  return <form className="space-y-6" action="/api/development/cli/authorize" method="post">
    {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
    <input name="run_ids" type="hidden" value={runs.join(",")} />
    <ConsentHeader mark={<TerminalMark />} title="Connect developer CLI" />
    {result.runs.length > 0 ? <ConsentList label="Academies" aside={`${runs.length}/${result.maxRuns}`} className="max-h-72 overflow-y-auto">
      {result.runs.map((item) => {
        const checked = runs.includes(item.id);
        return <li key={item.id}>
          <label htmlFor={`dev-cli-${item.id}`} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
            <Checkbox id={`dev-cli-${item.id}`} checked={checked} disabled={!checked && runs.length >= result.maxRuns}
              onCheckedChange={(value) => toggle(item.id, value === true)} />
            <span className="flex-1 truncate font-mono text-[0.8125rem]">{item.academySlug}</span>
            {runs[0] === item.id && <Badge variant="secondary">Default</Badge>}
          </label>
        </li>;
      })}
    </ConsentList> : <p role="status" className="rounded-lg border px-3 py-6 text-center text-sm text-muted-foreground">No synthetic academies available.</p>}
    <div className="grid gap-2">
      <Button className="h-10" name="decision" value="allow" type="submit" disabled={!runs.length}>Connect</Button>
      <Button variant="ghost" name="decision" value="deny" type="submit">Decline</Button>
    </div>
  </form>;
}
