import "@tanstack/react-start/server-only";
import { z } from "zod";
import { cookieAuthority } from "@/lib/supabase/authority";

export type AiConnection = { id: string; clientLabel: string; academyName: string | null; canEditDrafts: boolean; connectedAt: string; expiresAt: string };
export type AiAssistants = { available: boolean; serverUrl: string | null; connections: AiConnection[] };

const rowsSchema = z.array(z.object({
  id: z.string(), client_label: z.string(), scope: z.string(), created_at: z.string(), expires_at: z.string(),
  academies: z.object({ name: z.string() }).nullable(),
}));

/**
 * Development only: a deployed Edra MCP address (EDRA_MCP_REMOTE_URL) to show when this server has no MCP connector
 * of its own, so a local server can list and disconnect that deployment's connections from the shared database.
 */
function remoteServerUrl() {
  if (process.env.NODE_ENV === "production") return null;
  try {
    const url = new URL(process.env.EDRA_MCP_REMOTE_URL ?? "");
    return url.protocol === "https:" && url.pathname === "/api/mcp" && !url.search && !url.hash && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** The MCP server address to add in an assistant, and the signed-in member's active connections, newest first. */
export async function loadAiAssistants(): Promise<{ ok: true; userId: string; value: AiAssistants } | { ok: false; message: string }> {
  const authority = await cookieAuthority();
  if (!authority) return { ok: false, message: "Sign in again to see your AI assistants." };
  const { config } = await import("@/lib/mcp/oauth.server");
  const cfg = config();
  const { data, error } = await authority.db.from("mcp_connections").select("id, client_label, scope, created_at, expires_at, academies(name)")
    .is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(50);
  if (error) return { ok: false, message: "Couldn’t load your AI assistants. Try again." };
  const rows = rowsSchema.safeParse(data);
  if (!rows.success) return { ok: false, message: "Couldn’t load your AI assistants. Try again." };
  const serverUrl = cfg?.resource ?? remoteServerUrl();
  return { ok: true, userId: authority.userId, value: {
    available: Boolean(serverUrl), serverUrl,
    connections: rows.data.map(row => ({ id: row.id, clientLabel: row.client_label, academyName: row.academies?.name ?? null, canEditDrafts: row.scope.split(" ").includes("edra:lessons:draft"), connectedAt: row.created_at, expiresAt: row.expires_at })),
  } };
}

/**
 * Disconnects one of the member's assistants: the record must be theirs (RLS), then the grant is dropped from the
 * grant store so the assistant's token stops working at once, and the record is marked revoked.
 */
export async function disconnectAiAssistant(value: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = z.string().regex(/^[a-f0-9]{32}$/).safeParse(value);
  if (!id.success) return { ok: false, message: "Choose a connection." };
  const authority = await cookieAuthority();
  if (!authority) return { ok: false, message: "Sign in again to disconnect this assistant." };
  const owned = await authority.db.from("mcp_connections").select("id").eq("id", id.data).is("revoked_at", null).maybeSingle();
  if (owned.error) return { ok: false, message: "Couldn’t disconnect this assistant. Try again." };
  if (!owned.data) return { ok: true };
  const [{ env }, { grantRequest, endGrantSession }] = await Promise.all([import("cloudflare:workers"), import("@/lib/mcp/oauth.server")]);
  const store = env.EDRA_MCP_GRANTS;
  if (!store) return { ok: false, message: "AI assistant connections are unavailable." };
  const dropped = await grantRequest(store, id.data, "drop", {}).catch(() => null);
  if (!dropped?.ok) return { ok: false, message: "Couldn’t disconnect this assistant. Try again." };
  // A 7-day connection has its own sign-in session; end it too.
  if (dropped.status === 200) await endGrantSession(id.data, await dropped.json());
  const { error } = await authority.db.from("mcp_connections").update({ revoked_at: new Date().toISOString() }).eq("id", id.data);
  // The grant is already gone, so the assistant can no longer act; a failed mark only leaves the row until it expires.
  if (error) console.error("MCP connection revoke mark failed", error.code);
  return { ok: true };
}
