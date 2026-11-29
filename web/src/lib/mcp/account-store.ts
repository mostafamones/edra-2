
import type { Approval, ApprovalInput } from "./approval";
import type { Grant } from "./grants";

export type ConnectionGrant = Grant & {
  id: string;
  academyName: string;
  clientName: string;
  clientId: string;
  createdAt: number;
};

export type Activity = {
  id: string;
  connectionId: string;
  clientName: string;
  academyName: string;
  action: string;
  result: "started" | "succeeded" | "failed";
  time: number;
};

export type ConnectionSummary = Pick<ConnectionGrant, "id" | "academyName" | "clientName" | "createdAt" | "scope" | "sessionExpires">;
type Account = { grants: ConnectionGrant[]; activity: Activity[]; approvals?: Approval[] };
type Data = { id?: string; clientId?: string; grant?: ConnectionGrant; hash?: string; challenge?: string; resource?: string; redirectUri?: string; accessHash?: string; action?: string; eventId?: string; success?: boolean; payload?: ApprovalInput; subject?: string; academySlug?: string; approvalId?: string };

export interface AccountStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(time: number): Promise<void>;
}

const KEY = "account";
const MAX_CONNECTIONS = 20;
const MAX_ACTIVITY = 100;
const MAX_PENDING = 10;
const APPROVAL_MS = 10 * 60_000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const denied = () => new Response(null, { status: 404 });

function activity(grant: ConnectionGrant, action: string, result: Activity["result"], time: number): Activity {
  return { id: crypto.randomUUID(), connectionId: grant.id, clientName: grant.clientName, academyName: grant.academyName, action, result, time };
}

async function current(tx: AccountStorage, now: number) {
  const row = await tx.get<Account>(KEY);
  const grants = row?.grants.filter(grant => (grant.accessHash ? grant.sessionExpires : grant.codeExpires) > now) ?? [];
  const value = {
    grants,
    approvals: row?.approvals?.filter(entry => entry.expiresAt > now && grants.some(grant => grant.id === entry.connectionId && grant.accessHash)) ?? [],
    activity: row?.activity.filter(entry => entry.time + RETENTION_MS > now) ?? [],
  };
  return value;
}

async function save(tx: AccountStorage, value: Account) {
  value.activity = value.activity.slice(0, MAX_ACTIVITY);
  const next = Math.min(
    ...value.grants.map(grant => grant.accessHash ? grant.sessionExpires : grant.codeExpires),
    ...value.activity.map(entry => entry.time + RETENTION_MS),
    ...(value.approvals ?? []).map(entry => entry.expiresAt),
  );
  if (Number.isFinite(next)) {
    await tx.put(KEY, value);
    await tx.setAlarm(next);
  } else {
    await tx.delete(KEY);
  }
}

export async function cleanConnections(tx: AccountStorage) {
  await save(tx, await current(tx, Date.now()));
}

/** This object is private to the Worker. The caller chooses the account using a keyed identifier. */
export async function accountOperation(tx: AccountStorage, path: string, input: Data) {
  const now = Date.now();
  const value = await current(tx, now);
  const grant = value.grants.find(entry => entry.id === input.id);
  const matched = Boolean(grant?.accessHash && grant.accessHash === input.hash);

  switch (path) {
    case "create": {
      if (grant || !input.grant || input.grant.id !== input.id) return denied();
      if (value.grants.length >= MAX_CONNECTIONS) return new Response(null, { status: 429 });
      value.grants.push(input.grant);
      await save(tx, value);
      return new Response(null, { status: 204 });
    }
    case "exchange": {
      if (!grant || grant.accessHash || grant.sessionExpires <= now + 1000 || grant.resource !== input.resource
        || grant.codeHash !== input.hash || grant.challenge !== input.challenge || grant.redirectUri !== input.redirectUri || !input.accessHash) return denied();
      grant.accessHash = input.accessHash;
      grant.codeHash = "";
      value.activity.unshift(activity(grant, "connected", "succeeded", now));
      await save(tx, value);
      return Response.json({ expiresIn: Math.floor((grant.sessionExpires - now) / 1000), scope: grant.scope });
    }
    case "read": {
      if (!grant || !matched) return denied();
      const { academyId, clientId, sealedSession, resource, scope } = grant;
      return Response.json({ academyId, clientId, sealedSession, resource, scope });
    }
    case "revoke":
    case "owner-revoke": {
      if (grant && ((matched && grant.clientId === input.clientId) || path === "owner-revoke")) {
        value.grants = value.grants.filter(entry => entry.id !== grant.id);
        value.approvals = value.approvals.filter(entry => entry.connectionId !== grant.id);
        if (grant.accessHash) value.activity.unshift(activity(grant, "revoked", "succeeded", now));
        await save(tx, value);
      }
      return new Response(null, { status: 204 });
    }
    case "list": {
      const connections: ConnectionSummary[] = value.grants.filter(entry => entry.accessHash)
        .map(({ id, academyName, clientName, createdAt, scope, sessionExpires }) => ({ id, academyName, clientName, createdAt, scope, sessionExpires }))
        .sort((a, b) => b.createdAt - a.createdAt);
      return Response.json({ connections, activity: value.activity, approvals: value.approvals });
    }
    case "request-approval": {
      if (!grant || !matched || !input.payload || !input.subject || !input.academySlug) return denied();
      const payload = input.payload;
      const existing = value.approvals.find(entry => entry.connectionId === grant.id && entry.payload.idempotency_key === payload.idempotency_key);
      if (existing) return JSON.stringify(existing.payload) === JSON.stringify(payload) ? Response.json(existing) : new Response(null, { status: 409 });
      if (value.approvals.length >= MAX_PENDING) return new Response(null, { status: 429 });
      const approval: Approval = {
        id: crypto.randomUUID(), connectionId: grant.id, academyId: grant.academyId, academyName: grant.academyName,
        academySlug: input.academySlug, clientName: grant.clientName, subject: input.subject, payload,
        expiresAt: Math.min(now + APPROVAL_MS, grant.sessionExpires),
      };
      value.approvals.unshift(approval);
      await save(tx, value);
      return Response.json(approval);
    }
    case "claim-approval":
    case "decline-approval": {
      const approval = value.approvals.find(entry => entry.id === input.approvalId);
      const connection = value.grants.find(entry => entry.id === approval?.connectionId);
      if (!approval || !connection?.accessHash) return denied();
      value.approvals = value.approvals.filter(entry => entry.id !== approval.id);
      const entry = activity(connection, (path === "claim-approval" ? "approve_" : "decline_") + approval.payload.kind,
        path === "claim-approval" ? "started" : "succeeded", now);
      value.activity.unshift(entry);
      await save(tx, value);
      return Response.json({ approval, eventId: entry.id });
    }
    case "start": {
      if (!grant || !matched || !input.action) return denied();
      const entry = activity(grant, input.action, "started", now);
      value.activity.unshift(entry);
      await save(tx, value);
      return Response.json({ eventId: entry.id });
    }
    case "finish": {
      const entry = value.activity.find(item => item.id === input.eventId && item.connectionId === input.id);
      if (!entry || entry.result !== "started") return denied();
      entry.result = input.success ? "succeeded" : "failed";
      await save(tx, value);
      return new Response(null, { status: 204 });
    }
    default: return denied();
  }
}
