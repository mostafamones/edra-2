
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { SettingsGroup } from "@/components/shared/settings-group";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { scopeLabels } from "@/lib/mcp/scopes";
import { decideAssistantApproval, getAssistantConnections, revokeAssistantConnection } from "@/routes/-functions/mcp";

const time = (value: number) => new Date(value).toLocaleString();
const label = (action: string) => action === "connected" ? "Connected" : action === "revoked" ? "Revoked" : action.replaceAll("_", " ");

export function AssistantConnections({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const [showActivity, setShowActivity] = useState(false);
  const key = ["assistant-connections", userId] as const;
  const connections = useQuery({ queryKey: key, queryFn: () => getAssistantConnections(), staleTime: 0, gcTime: 0, retry: false });
  const revoke = useMutation({
    mutationFn: (id: string) => revokeAssistantConnection({ data: { id } }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: key }); toast.success("Connection revoked"); },
    onError: () => toast.error("Couldn’t revoke connection. Try again."),
  });

  const review = useMutation({
    mutationFn: (data: { id: string; approve: boolean }) => decideAssistantApproval({ data }),
    onSuccess: result => {
      void queryClient.invalidateQueries({ queryKey: key });
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey: key }); toast.error("Couldn’t confirm the outcome. Check the source record."); },
  });

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("MCP URL copied");
    } catch {
      toast.error("Couldn’t copy the MCP URL.");
    }
  }

  const state = connections.data;
  return <div id="connected-apps" className="scroll-mt-6">
    <SettingsGroup title="AI Assistants">
      {connections.isPending && <div role="status" aria-label="Loading connections" className="px-6 py-5"><Skeleton className="h-8 w-full" /></div>}
      {connections.isError && <div className="p-4">
        <Alert variant="destructive"><AlertDescription>Couldn’t load connections.</AlertDescription></Alert>
        <Button variant="outline" className="mt-3" onClick={() => void connections.refetch()}>Try again</Button>
      </div>}
      {state?.enabled === false && <p className="px-6 py-5 text-sm">AI assistant connections aren’t enabled on this deployment.</p>}
      {state?.enabled && <>
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-5">
          <div className="min-w-0">
            <p className="font-medium">MCP server URL</p>
            <code className="break-all text-sm text-muted-foreground">{state.url}</code>
          </div>
          <Button variant="outline" onClick={() => void copy(state.url)}>Copy URL</Button>
        </div>
        <div className="px-6 py-5 text-sm">
          <p>Add the server URL in your assistant’s MCP settings, choose OAuth, then sign in and choose an academy.</p>
          <a className="mt-2 inline-block underline" href="https://developers.openai.com/api/docs/guides/custom-mcp-server">ChatGPT setup</a>
        </div>
        {state.connections.length === 0 ? <p className="px-6 py-5 text-sm">No active connections</p> :
          <ul className="divide-y divide-border/60" aria-label="Active connections">
            {state.connections.map(connection => <li key={connection.id} className="flex flex-wrap items-start justify-between gap-3 px-6 py-5">
              <div>
                <p className="font-medium">{connection.clientName} · {connection.academyName}</p>
                <ul className="mt-1 text-sm text-muted-foreground">
                  {connection.scope.split(" ").map(scope => <li key={scope}>{scopeLabels[scope] ?? scope}</li>)}
                </ul>
                <p className="mt-1 text-sm text-muted-foreground">Expires <time dateTime={new Date(connection.sessionExpires).toISOString()}>{time(connection.sessionExpires)}</time></p>
              </div>
              <Button variant="outline" disabled={revoke.isPending}
                aria-label={"Revoke " + connection.clientName + " connection for " + connection.academyName}
                onClick={() => revoke.mutate(connection.id)}>{revoke.isPending && revoke.variables === connection.id ? "Revoking…" : "Revoke"}</Button>
            </li>)}
          </ul>}
        {state.approvals.length > 0 && <div className="px-6 py-5">
          <h3 className="font-medium">Pending approvals</h3>
          <ul className="mt-2 divide-y divide-border/60">
            {state.approvals.map(approval => {
              const slug = "/" + encodeURIComponent(approval.academySlug);
              const payload = approval.payload;
              const details = payload.kind === "publish_lesson" ? { title: "Publish lesson", url: slug + "/content/" + payload.lesson_id }
                : payload.kind === "publish_attendance" ? { title: "Publish attendance", url: slug + "/attendance/" + payload.session_id }
                  : { title: "Announce assignment results", url: slug + "/assignments/" + payload.assignment_id };
              return <li key={approval.id} className="space-y-2 py-4 text-sm">
                <p className="font-medium">{details.title} · {approval.subject}</p>
                <p>{approval.clientName} · {approval.academyName}</p>
                {payload.kind === "publish_assignment_results" ? <details>
                  <summary>{payload.items.length} selected student records</summary>
                  <ul className="mt-1 space-y-1">{payload.items.map(item => <li key={item.annual_student_record_id}>
                    <a className="underline" href={"/" + slug + "/students/" + item.annual_student_record_id}>{item.annual_student_record_id}</a>
                  </li>)}</ul>
                </details> : <p>{payload.kind === "publish_lesson" ? "Draft version " + payload.expected_version : "Attendance revision " + payload.expected_revision}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" size="sm"><a href={details.url}>Review record</a></Button>
                  <Button variant="outline" size="sm" disabled={review.isPending} onClick={() => review.mutate({ id: approval.id, approve: false })}>Decline</Button>
                  <Button size="sm" disabled={review.isPending} onClick={() => review.mutate({ id: approval.id, approve: true })}>Approve publication</Button>
                </div>
              </li>;
            })}
          </ul>
        </div>}
        <div className="px-6 py-5">
          <Button variant="outline" aria-expanded={showActivity} aria-controls="assistant-activity" onClick={() => setShowActivity(value => !value)}>Recent activity</Button>
          {showActivity && <div id="assistant-activity">
            {state.activity.length === 0 ? <p className="mt-3 text-sm">No activity yet</p> :
              <ul className="mt-3 divide-y divide-border/60">
                {state.activity.map(entry => <li key={entry.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                  <p>{entry.clientName} · {entry.academyName} · <span className="capitalize">{label(entry.action)}</span> · {entry.result}</p>
                  <time className="text-muted-foreground" dateTime={new Date(entry.time).toISOString()}>{time(entry.time)}</time>
                </li>)}
              </ul>}
          </div>}
        </div>
      </>}
    </SettingsGroup>
  </div>;
}
