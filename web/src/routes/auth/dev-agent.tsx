import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { loadDevAgentConsent } from "../-functions/dev-agent";

// Local agent runner consent (docs/technical/dev-agent-cli.md). Local development app only.
export const Route = createFileRoute("/auth/dev-agent")({
  loaderDeps: ({ search }) => search,
  loader: async ({ location }) => {
    const result = await loadDevAgentConsent({ data: { query: location.searchStr } });
    if (result.status === "sign-in") throw redirect({ to: "/auth/login", search: { next: location.pathname + location.searchStr } });
    return result;
  },
  head: () => ({ meta: [{ title: "Authorize local agent · Edra" }, { name: "referrer", content: "strict-origin" }, { name: "robots", content: "noindex" }] }),
  component: Consent,
});

const FAILURES = { unavailable: "Local agent verification is unavailable.", invalid: "This authorization request is invalid.", forbidden: "This account cannot authorize a local agent.", "sign-in": "Sign in to continue." } as const;

function Consent() {
  const result = Route.useLoaderData();
  return <section>
    <h1 className="text-2xl font-semibold">Authorize local agent</h1>
    {result.status === "ready" ? <form className="mt-6 space-y-5" action="/api/development/agent/authorize" method="post">
      {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
      <dl className="text-sm">
        <dt className="text-muted-foreground">Runner</dt>
        <dd className="font-medium">{result.label}</dd>
      </dl>
      <div className="flex justify-end gap-2">
        <Button variant="outline" name="decision" value="deny" type="submit">Decline</Button>
        <Button name="decision" value="allow" type="submit">Authorize</Button>
      </div>
    </form> : <p role="alert" className="mt-4">{FAILURES[result.status]}</p>}
  </section>;
}
