import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const loadMcpConsent = createServerFn({ method: "GET" })
  .validator(z.object({ query: z.string().max(4096) }))
  .handler(async ({ data }) => (await import("@/lib/mcp/oauth.server")).loadMcpConsent(data));

export const getAssistantConnections = createServerFn({ method: "GET" })
  .handler(async () => (await import("@/lib/mcp/settings.server")).connectionSettings());

export const revokeAssistantConnection = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().regex(/^[a-f0-9]{32}$/) }))
  .handler(async ({ data }) => (await import("@/lib/mcp/settings.server")).revokeConnection(data.id));

export const decideAssistantApproval = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.guid(), approve: z.boolean() }))
  .handler(async ({ data }) => (await import("@/lib/mcp/settings.server")).decideApproval(data.id, data.approve));
