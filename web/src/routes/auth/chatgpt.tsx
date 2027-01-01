import { createFileRoute, redirect } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { PencilEdit02Icon, Tick02Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { AssistantMark } from "@/components/shared/brands";
import { TextInput } from "@/components/shared/app-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ConsentFailure, ConsentHeader, ConsentList } from "@/modules/auth/components/consent";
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
  if (result.status !== "ready") return <ConsentFailure message={result.status === "invalid" ? "This connection request is invalid." : "AI assistant connections are unavailable."} />;
  const available = result.academies.length > 0;
  return <form className="space-y-6" action="/api/mcp/authorize" method="post">
    {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
    <ConsentHeader mark={<AssistantMark label={result.clientLabel} className="size-12 rounded-xl bg-muted" iconClassName="size-6" />} title={`Connect ${result.clientLabel}`}>
      {/* Self-registered names are chosen by the assistant itself; the badge and return address are what Edra can vouch for. */}
      {!result.verified && <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-muted-foreground">
        <Badge variant="outline">Unverified</Badge>
        <span className="break-all">Returns to {result.destination}</span>
      </div>}
    </ConsentHeader>
    {available ? <>
      <ConsentList label="Access">
        <li className="flex items-center gap-3 px-3 py-2.5">
          <HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} className="size-[1.125rem] shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="flex-1">View students, sessions, lessons and messages</span>
          <HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-label="Included" />
        </li>
        {result.canRequestEdits && <li className="flex items-center gap-3 px-3 py-2.5">
          <HugeiconsIcon icon={PencilEdit02Icon} strokeWidth={1.5} className="size-[1.125rem] shrink-0 text-muted-foreground" aria-hidden="true" />
          <Label htmlFor="mcp-edits" className="flex-1 font-normal">Make changes</Label>
          <Switch id="mcp-edits" name="allow_draft_edits" value="yes" />
        </li>}
      </ConsentList>
      <ConsentList label="Academies" aside={result.academies.length > 1 ? result.academies.length : undefined} className="max-h-44 overflow-y-auto">
        {result.academies.map(item => <li key={item.id} className="truncate px-3 py-2.5">{item.name}</li>)}
      </ConsentList>
      {/* Connect confirms the password for a 7-day connection; the 1-hour option skips it and borrows this browser's session. */}
      <TextInput label="Password" name="password" type="password" autoComplete="current-password" required
        error={result.passwordError ? "Incorrect password." : undefined} />
    </> : <p role="status" className="rounded-lg border px-3 py-6 text-center text-sm text-muted-foreground">{"You aren't staff at any academy."}</p>}
    <div className="space-y-2">
      {available && <Button className="h-10 w-full" name="decision" value="allow" type="submit">Connect for 7 days</Button>}
      <div className={available ? "grid grid-cols-2 gap-2" : "grid"}>
        {available && <Button variant="outline" name="decision" value="allow_hour" type="submit" formNoValidate>Connect for 1 hour</Button>}
        <Button variant="ghost" name="decision" value="deny" type="submit" formNoValidate>Decline</Button>
      </div>
    </div>
  </form>;
}
