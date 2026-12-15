import { concernRpc, team } from "./concerns";

/**
 * Browser Supabase client fixture. Concern reads go to the in-memory concerns fixture, the team list returns
 * synthetic staff, and storage signs no avatars, so the UI shows initials. Nothing leaves the page.
 */
const members = team.map(({ id, name, role }) => ({
  user_id: id, role, created_at: "2026-01-01T00:00:00Z", suspended_at: null, profiles: { full_name: name, display_name: null, phone: null, avatar_path: null },
}));
/** A chainable, awaitable query that ignores filters: the preview academy is the only one. */
function query(data: unknown) {
  const result = Promise.resolve({ data, error: null });
  const chain: Record<string, unknown> = { then: result.then.bind(result) };
  for (const method of ["select", "eq", "order", "range", "abortSignal"]) chain[method] = () => chain;
  return chain;
}
const client = {
  rpc: (name: string, input: Record<string, unknown> = {}) => concernRpc(name, input),
  from: (table: string) => query(table === "academy_memberships" ? members : []),
  storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
};
export const createClient = () => client;
