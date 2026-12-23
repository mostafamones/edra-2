import { useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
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
  const toggle = (id: string, checked: boolean) => setRuns((current) => checked ? [...current.filter((run) => run !== id), id] : current.filter((run) => run !== id));
  return <section>
    <h1 className="text-2xl font-semibold">Connect developer CLI</h1>
    {result.status === "ready" ? <form className="mt-6 space-y-5" action="/api/development/cli/authorize" method="post">
      {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
      <input name="run_ids" type="hidden" value={runs.join(",")} />
      {result.runs.length > 0 ? <FieldSet>
        <FieldLegend variant="label">Academies</FieldLegend>
        <FieldGroup className="gap-3">
          {result.runs.map((item) => <Field key={item.id} orientation="horizontal">
            <Checkbox id={`dev-cli-${item.id}`} checked={runs.includes(item.id)} disabled={!runs.includes(item.id) && runs.length >= result.maxRuns}
              onCheckedChange={(checked) => toggle(item.id, checked === true)} />
            <FieldLabel htmlFor={`dev-cli-${item.id}`} className="font-normal">{item.academySlug}</FieldLabel>
          </Field>)}
        </FieldGroup>
      </FieldSet> : <p role="status">No synthetic academies available.</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" name="decision" value="deny" type="submit">Decline</Button>
        <Button name="decision" value="allow" type="submit" disabled={!runs.length}>Connect</Button>
      </div>
    </form> : <p role="alert" className="mt-4">{FAILURES[result.status]}</p>}
  </section>;
}
