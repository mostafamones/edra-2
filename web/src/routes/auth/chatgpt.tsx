import { useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { loadMcpConsent } from "../-functions/mcp";

export const Route = createFileRoute("/auth/chatgpt")({
  loaderDeps: ({ search }) => search,
  loader: async ({ location }) => {
    const result = await loadMcpConsent({ data: { query: location.searchStr } });
    if (result.status === "sign-in") throw redirect({ to: "/auth/login", search: { next: location.pathname + location.searchStr } });
    return result;
  },
  head: () => ({ meta: [{ title: "Connect AI assistant · Edra" }, { name: "referrer", content: "no-referrer" }, { name: "robots", content: "noindex" }] }),
  component: Consent,
});

function Consent() {
  const result = Route.useLoaderData();
  const [academy, setAcademy] = useState("");
  return <section>
    <h1 className="text-2xl font-semibold">Connect {result.status === "ready" ? result.clientLabel : "AI assistant"}</h1>
    {result.status === "ready" ? <form className="mt-6 space-y-5" action="/api/mcp/authorize" method="post">
      {result.fields.map(([key, value]) => <input key={key} name={key} type="hidden" value={value} />)}
      <div className="space-y-2">
        <Label htmlFor="mcp-academy">Academy</Label>
        <Select name="academy_id" value={academy} onValueChange={setAcademy}>
          <SelectTrigger id="mcp-academy" className="w-full" disabled={!result.academies.length}><SelectValue placeholder="Select academy" /></SelectTrigger>
          <SelectContent>{result.academies.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {result.academies.length ? <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>Read academy and lesson information</li>
      </ul> : <p role="status">No staff academies available.</p>}
      {academy && result.permissions.length > 0 && <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium">Optional permissions</legend>
        {result.permissions.map(permission => <div key={permission.scope} className="flex items-center gap-2">
          <Checkbox id={permission.scope} name="permissions" value={permission.scope} />
          <Label htmlFor={permission.scope}>{permission.label}</Label>
        </div>)}
      </fieldset>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" name="decision" value="deny" type="submit">Decline</Button>
        <Button name="decision" value="allow" type="submit" disabled={!academy}>Connect</Button>
      </div>
    </form> : <p role="alert" className="mt-4">{result.status === "invalid" ? "This connection request is invalid." : "AI assistant connections are unavailable."}</p>}
  </section>;
}
