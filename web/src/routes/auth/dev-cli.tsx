import { useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  const [run, setRun] = useState("");
  return <section>
    <h1 className="text-2xl font-semibold">Connect developer CLI</h1>
    {result.status === "ready" ? <form className="mt-6 space-y-5" action="/api/development/cli/authorize" method="post">
      {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
      <input name="run_id" type="hidden" value={run} />
      <div className="space-y-2">
        <Label htmlFor="dev-cli-academy">Academy</Label>
        <Select value={run} onValueChange={setRun}>
          <SelectTrigger id="dev-cli-academy" className="w-full" disabled={!result.runs.length}><SelectValue placeholder="Select academy" /></SelectTrigger>
          <SelectContent>{result.runs.map((item) => <SelectItem key={item.id} value={item.id}>{item.academySlug}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {result.runs.length === 0 && <p role="status">No synthetic academies available.</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" name="decision" value="deny" type="submit">Decline</Button>
        <Button name="decision" value="allow" type="submit" disabled={!run}>Connect</Button>
      </div>
    </form> : <p role="alert" className="mt-4">{FAILURES[result.status]}</p>}
  </section>;
}
