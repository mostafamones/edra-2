import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { loadMcpConsent } from "../-functions/mcp";

export const Route = createFileRoute("/auth/chatgpt")({
  loaderDeps: ({ search }) => search,
  loader: async ({ location }) => {
    const result = await loadMcpConsent({ data: { query: location.searchStr } });
    if (result.status === "sign-in") throw redirect({ to: "/auth/login", search: { next: location.pathname + location.searchStr } });
    return result;
  },
  head: () => ({ meta: [{ title: "Connect AI assistant · Edra" }, { name: "referrer", content: "strict-origin" }, { name: "robots", content: "noindex" }] }),
  component: Consent,
});

function Consent() {
  const result = Route.useLoaderData();
  return <section>
    <h1 className="text-2xl font-semibold">Connect {result.status === "ready" ? result.clientLabel : "AI assistant"}</h1>
    {result.status === "ready" ? <form className="mt-6 space-y-5" action="/api/mcp/authorize" method="post">
      {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
      {result.academies.length ? <>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Read academy and lesson information in your academies</li>
        </ul>
        <div className="space-y-2">
          <h2 className="text-sm font-medium">Academies</h2>
          <ul className="space-y-1 text-sm text-muted-foreground">{result.academies.map(item => <li key={item.id}>{item.name}</li>)}</ul>
        </div>
      </> : <p role="status">No staff academies available.</p>}
      {result.canRequestEdits && result.academies.length > 0 && <div className="flex items-center gap-2">
        <Checkbox id="mcp-draft-edits" name="allow_draft_edits" value="yes" />
        <Label htmlFor="mcp-draft-edits">Allow edits to lesson draft titles and descriptions</Label>
      </div>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" name="decision" value="deny" type="submit">Decline</Button>
        <Button name="decision" value="allow" type="submit" disabled={!result.academies.length}>Connect</Button>
      </div>
    </form> : <p role="alert" className="mt-4">{result.status === "invalid" ? "This connection request is invalid." : "AI assistant connections are unavailable."}</p>}
  </section>;
}
