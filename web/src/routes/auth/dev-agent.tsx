import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ConsentFailure, ConsentHeader, TerminalMark } from "@/modules/auth/components/consent";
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
  if (result.status !== "ready") return <ConsentFailure message={FAILURES[result.status]} />;
  return <form className="space-y-6" action="/api/development/agent/authorize" method="post">
    {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
    <ConsentHeader mark={<TerminalMark />} title="Authorize local agent" />
    <dl className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm">
      <dt className="text-muted-foreground">Runner</dt>
      <dd className="truncate font-mono text-[0.8125rem]">{result.label}</dd>
    </dl>
    <div className="grid gap-2">
      <Button className="h-10" name="decision" value="allow" type="submit">Authorize</Button>
      <Button variant="ghost" name="decision" value="deny" type="submit">Decline</Button>
    </div>
  </form>;
}
