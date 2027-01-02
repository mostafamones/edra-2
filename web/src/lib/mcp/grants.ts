/** Private Worker binding. Only the Edra Worker can send requests to this object. */
export interface Grant {
  clientId: string;
  sealedSession: number[];
  resource: string;
  scope: string;
  sessionExpires: number;
  challenge: string;
  redirectUri: string;
  codeHash: string;
  codeExpires: number;
  accessHash?: string;
  /** Risky actions prepared by a tool and waiting for confirm_action, keyed by confirmation id. */
  pending?: Record<string, PendingAction>;
}

/** A prepared action: what to run, for which academy, with exactly which input, until when. */
export interface PendingAction { action: string; academyId: string; userId: string; input: unknown; expires: number }
const MAX_PENDING = 20;

export interface GrantNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: Grant): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(time: number): Promise<void>;
  transaction<T>(callback: (transaction: Pick<Storage, "get" | "put" | "delete" | "setAlarm">) => Promise<T>): Promise<T>;
}

const ended = (grant: Grant) => ({ clientId: grant.clientId, redirectUri: grant.redirectUri, scope: grant.scope, sealedSession: grant.sealedSession });

export class McpGrantStore {
  constructor(private readonly state: { storage: Storage }) {}

  async fetch(request: Request) {
    const input = await request.json() as { grant?: Grant; hash?: string; challenge?: string; resource?: string; redirectUri?: string; accessHash?: string; previous?: number[]; sealedSession?: number[]; pendingId?: string; pending?: PendingAction };
    return this.state.storage.transaction(async tx => {
      const grant = await tx.get<Grant>("grant");
      const now = Date.now();
      switch (new URL(request.url).pathname) {
        case "/create": {
          if (grant || !input.grant) break;
          await tx.put("grant", input.grant);
          await tx.setAlarm(input.grant.codeExpires);
          return new Response(null, { status: 204 });
        }
        case "/exchange": {
          if (!grant || grant.accessHash || grant.codeExpires <= now || grant.sessionExpires <= now + 1000
            || grant.resource !== input.resource || grant.codeHash !== input.hash || grant.challenge !== input.challenge || grant.redirectUri !== input.redirectUri || !input.accessHash) break;
          await tx.put("grant", { ...grant, accessHash: input.accessHash, codeHash: "" });
          await tx.setAlarm(grant.sessionExpires);
          return Response.json({ expiresIn: Math.floor((grant.sessionExpires - now) / 1000), scope: grant.scope });
        }
        case "/read": {
          if (!grant?.accessHash || grant.sessionExpires <= now || grant.accessHash !== input.hash) break;
          return Response.json({ clientId: grant.clientId, redirectUri: grant.redirectUri, sealedSession: grant.sealedSession, resource: grant.resource, scope: grant.scope });
        }
        case "/revoke": {
          if (!grant?.accessHash || grant.accessHash !== input.hash) return new Response(null, { status: 204 });
          await tx.delete("grant");
          // The caller ends a 7-day connection's own Supabase session with this.
          return Response.json(ended(grant));
        }
        // Stores a refreshed session only if no other request rotated it first.
        case "/rotate": {
          if (!grant?.accessHash || grant.accessHash !== input.hash || !Array.isArray(input.sealedSession) || !Array.isArray(input.previous)) break;
          if (JSON.stringify(grant.sealedSession) !== JSON.stringify(input.previous)) return new Response(null, { status: 409 });
          await tx.put("grant", { ...grant, sealedSession: input.sealedSession });
          return new Response(null, { status: 204 });
        }
        // Prepared actions live with the grant, so revoking or expiring the grant discards them too.
        case "/pending-put": {
          if (!grant?.accessHash || grant.accessHash !== input.hash || !input.pendingId || !input.pending) break;
          const live = Object.entries(grant.pending ?? {}).filter(([, item]) => item.expires > now).slice(-(MAX_PENDING - 1));
          await tx.put("grant", { ...grant, pending: Object.fromEntries([...live, [input.pendingId, input.pending]]) });
          return new Response(null, { status: 204 });
        }
        // Single use: the action is removed as it is returned.
        case "/pending-take": {
          if (!grant?.accessHash || grant.accessHash !== input.hash || !input.pendingId) break;
          const item = grant.pending?.[input.pendingId];
          if (!item) break;
          const rest = { ...grant.pending };
          delete rest[input.pendingId];
          await tx.put("grant", { ...grant, pending: rest });
          if (item.expires <= now) break;
          return Response.json(item);
        }
        // Disconnect from Edra's Account page. Only the Edra Worker can reach this object, and it checks that the
        // signed-in person owns the connection (their RLS-visible record) before dropping the grant.
        case "/drop": {
          if (!grant) return new Response(null, { status: 204 });
          await tx.delete("grant");
          return Response.json(ended(grant));
        }
      }
      return new Response(null, { status: 404 });
    });
  }

  async alarm() {
    await this.state.storage.transaction(async tx => {
      const grant = await tx.get<Grant>("grant");
      if (!grant) return;
      const expires = grant.accessHash ? grant.sessionExpires : grant.codeExpires;
      if (expires <= Date.now()) await tx.delete("grant");
      else await tx.setAlarm(expires);
    });
  }
}
