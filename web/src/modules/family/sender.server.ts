import "@tanstack/react-start/server-only";

import { z } from "zod";

import { checkAccount, graphApiVersion, listTemplates, whatsappConfig, type AccountTemplate } from "@/lib/messaging/whatsapp";
import type { Database } from "@/lib/supabase/database.types";
import { academyMember, type AcademyMember } from "@/lib/supabase/membership";
import { isAcademyManager } from "@/modules/academies/roles";

import { templateProblem } from "./compatibility";
import { checkParentSender, loadSenders, ownSender, serviceDb } from "./dispatch.server";
import { LIBRARY_NAMES, MESSAGE_KINDS, TEMPLATE_LIBRARY, TEMPLATE_SETS } from "./library";
import type { MessageKind } from "./templates";
import type { FamilyResult } from "./types";

/**
 * Parent-message sender settings. Owners and Head Admins connect, change and remove the academy's
 * own WhatsApp account; Admins see its status. Credentials go straight to Supabase Vault through the
 * database and never come back to the browser; reads that need the token run with the service role
 * after the caller's membership is checked here (and roles again in the database for writes).
 */
const fail = (code: string, message: string) => ({ ok: false as const, code, message });
const forbidden = () => fail("forbidden", "You do not have permission to do this.");
const unavailable = () => fail("unavailable", "Couldn’t reach Edra. Check your connection and try again.");
const invalid = () => fail("validation", "Check the request and try again.");
const meta = () => fail("meta_unavailable", "Couldn’t reach WhatsApp. Try again.");

const kind = z.enum(MESSAGE_KINDS);
const choice = z.object({
  edraOption: z.number().int(), ownName: z.string().nullable(), ownLanguage: z.string().nullable(),
  ownStatus: z.enum(["approved", "problem"]).nullable(), ownProblem: z.string().nullable(),
});
const account = z.object({
  phoneNumberId: z.string(), businessAccountId: z.string(), displayPhone: z.string().nullable(), verifiedName: z.string().nullable(),
  quality: z.string().nullable(), tokenExpiresAt: z.string().nullable(), directSend: z.boolean(), directSendRejectedAt: z.string().nullable(),
  health: z.enum(["ok", "paused"]), healthCode: z.string().nullable(), healthDetail: z.string().nullable(), checkedAt: z.string().nullable(),
  webhookKey: z.string().nullable(), webhookReceivedAt: z.string().nullable(), verifyToken: z.string().nullable(),
});
const settingsSchema = z.object({
  development: z.boolean(),
  canEdit: z.boolean().optional(),
  provider: z.enum(["edra", "own"]).optional(),
  language: z.enum(["ar", "en"]).optional(),
  account: account.nullable().optional(),
  choices: z.record(z.string(), choice).optional(),
});

export type SenderAccount = z.infer<typeof account>;
export type TemplateChoice = z.infer<typeof choice>;
export type MessageSettings = {
  development: boolean;
  /** Edra's sender readiness. */
  delivery: "live" | "test" | "off";
  /** Managers only from here. */
  canEdit: boolean;
  provider: "edra" | "own";
  language: "ar" | "en";
  account: SenderAccount | null;
  choices: Record<MessageKind, TemplateChoice>;
  /** Approval status of each Edra library template (`name:language`), when Edra's account is configured to report it. */
  library: Record<string, string> | null;
};

const defaultChoice = (): TemplateChoice => ({ edraOption: 1, ownName: null, ownLanguage: null, ownStatus: null, ownProblem: null });

async function edraLibraryStatus(): Promise<Record<string, string> | null> {
  const edra = whatsappConfig();
  if (!edra?.businessAccountId) return null;
  const result = await listTemplates(edra, edra.businessAccountId, null).catch(() => null);
  if (!result?.ok) return null;
  return Object.fromEntries(result.data.filter(entry => LIBRARY_NAMES.has(entry.name)).map(entry => [`${entry.name}:${entry.language}`, entry.status]));
}

function toSettings(data: unknown, library: Record<string, string> | null): MessageSettings | null {
  const parsed = settingsSchema.safeParse(data);
  if (!parsed.success) return null;
  const value = parsed.data;
  return {
    development: value.development, delivery: whatsappConfig()?.mode ?? "off",
    canEdit: value.canEdit ?? false, provider: value.provider ?? "edra", language: value.language ?? "en", account: value.account ?? null,
    choices: Object.fromEntries(MESSAGE_KINDS.map(entry => [entry, value.choices?.[entry] ?? defaultChoice()])) as Record<MessageKind, TemplateChoice>,
    library,
  };
}

export async function getMessageSettings(academyId: unknown): Promise<FamilyResult<MessageSettings>> {
  if (typeof academyId !== "string") return invalid();
  const actor = await academyMember(academyId);
  if (!actor) return forbidden();
  const [{ data, error }, library] = await Promise.all([
    actor.db.rpc("get_parent_message_settings", { p_academy_id: academyId }),
    isAcademyManager(actor.role) ? edraLibraryStatus() : Promise.resolve(null),
  ]);
  const settings = error ? null : toSettings(data, library);
  return settings ? { ok: true, data: settings } : unavailable();
}

const editor = (actor: AcademyMember | null) => actor && (actor.role === "owner" || actor.role === "head_admin") ? actor : null;

function rpcFailure(message: string) {
  switch (message) {
    case "forbidden": return forbidden();
    case "not_connected": return fail("not_connected", "Connect a WhatsApp account first.");
    case "phone_in_use": return fail("phone_in_use", "This phone number is already connected to another academy.");
    default: return unavailable();
  }
}

async function settingsAfter(rpc: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<FamilyResult<MessageSettings>> {
  const { data, error } = await rpc;
  if (error) return rpcFailure(error.message);
  const settings = toSettings(data, await edraLibraryStatus());
  return settings ? { ok: true, data: settings } : unavailable();
}

const digits = z.string().trim().regex(/^\d{1,30}$/);
const connectInput = z.object({
  academyId: z.guid(), phoneNumberId: digits, businessAccountId: digits,
  accessToken: z.string().trim().min(20).max(4096), appSecret: z.string().trim().regex(/^[0-9a-f]{32}$/i),
});

const CONNECT_ERRORS: Record<string, string> = {
  phone_not_in_account: "This phone number isn’t in that WhatsApp Business Account.",
  190: "WhatsApp rejected the access token. Check it and try again.",
  100: "WhatsApp rejected these details. Check the IDs and app secret.",
};

/** Verifies the credentials with Meta, then stores them as Vault secrets and switches to the own account. */
export async function connectSender(value: unknown): Promise<FamilyResult<MessageSettings>> {
  const input = connectInput.safeParse(value);
  if (!input.success) return fail("validation", "Check the highlighted fields.");
  const actor = editor(await academyMember(input.data.academyId));
  if (!actor) return forbidden();
  const version = graphApiVersion();
  if (!version) return unavailable();
  const { phoneNumberId, businessAccountId, accessToken, appSecret } = input.data;
  const check = await checkAccount({ phoneNumberId, accessToken, graphApiVersion: version }, businessAccountId, appSecret);
  if (!check.ok) {
    if (!check.connection) return meta();
    return fail("rejected", CONNECT_ERRORS[check.code] ?? `WhatsApp rejected these details (${check.code}). Check them and try again.`);
  }
  if (check.data.tokenExpiresAt && Date.parse(check.data.tokenExpiresAt) < Date.now() + 7 * 86_400_000) {
    return fail("token_expiring", "This token expires soon. Use a permanent system user token.");
  }
  return settingsAfter(actor.db.rpc("connect_parent_message_sender", {
    p_academy_id: input.data.academyId, p_phone_number_id: phoneNumberId, p_business_account_id: businessAccountId,
    p_access_token: accessToken, p_app_secret: appSecret, p_token_expires_at: check.data.tokenExpiresAt,
    p_display_phone: check.data.displayPhone, p_verified_name: check.data.verifiedName, p_quality: check.data.quality,
  } as Database["public"]["Functions"]["connect_parent_message_sender"]["Args"]));
}

export async function disconnectSender(academyId: unknown): Promise<FamilyResult<MessageSettings>> {
  if (!z.guid().safeParse(academyId).success) return invalid();
  const actor = editor(await academyMember(academyId as string));
  if (!actor) return forbidden();
  return settingsAfter(actor.db.rpc("disconnect_parent_message_sender", { p_academy_id: academyId as string }));
}

const updateInput = z.object({
  academyId: z.guid(), provider: z.enum(["edra", "own"]).optional(), language: z.enum(["ar", "en"]).optional(), directSend: z.boolean().optional(),
});
export async function updateSender(value: unknown): Promise<FamilyResult<MessageSettings>> {
  const input = updateInput.safeParse(value);
  if (!input.success) return invalid();
  const actor = editor(await academyMember(input.data.academyId));
  if (!actor) return forbidden();
  return settingsAfter(actor.db.rpc("set_parent_message_sender", {
    p_academy_id: input.data.academyId, p_provider: input.data.provider ?? null, p_language: input.data.language ?? null,
    p_direct_send: input.data.directSend ?? null,
  } as unknown as Database["public"]["Functions"]["set_parent_message_sender"]["Args"]));
}

export type AccountTemplateOption = Pick<AccountTemplate, "name" | "language" | "status" | "category" | "body"> & {
  /** Update types this template can carry. */
  fits: MessageKind[];
};

async function accountTemplates(academyId: string): Promise<FamilyResult<AccountTemplate[]>> {
  const db = serviceDb();
  const version = graphApiVersion();
  if (!db || !version) return unavailable();
  const row = (await loadSenders(db, [academyId]))?.get(academyId);
  const own = ownSender(row, version);
  if (!own) return fail("not_connected", "Connect a WhatsApp account first.");
  const result = await listTemplates(own, own.businessAccountId, null);
  return result.ok ? { ok: true, data: result.data } : result.connection ? fail("rejected", "WhatsApp rejected the saved account. Update its details.") : meta();
}

/** The own account's templates, each with the update types it fits. Managers only. */
export async function listAccountTemplates(academyId: unknown): Promise<FamilyResult<AccountTemplateOption[]>> {
  if (!z.guid().safeParse(academyId).success) return invalid();
  const actor = await academyMember(academyId as string);
  if (!actor || !isAcademyManager(actor.role)) return forbidden();
  const result = await accountTemplates(academyId as string);
  if (!result.ok) return result;
  return { ok: true, data: result.data.map(entry => ({
    name: entry.name, language: entry.language, status: entry.status, category: entry.category, body: entry.body,
    fits: MESSAGE_KINDS.filter(entryKind => templateProblem(entry, entryKind) === null),
  })) };
}

const PROBLEMS: Record<string, string> = {
  missing: "That template no longer exists in the account.",
  not_approved: "That template isn’t approved yet.",
  category: "Authentication templates can’t be used for updates.",
  parameters: "That template’s placeholders don’t match this update.",
  extra_parameters: "That template needs a media header or dynamic button, which updates can’t fill.",
};

const chooseInput = z.object({
  academyId: z.guid(), kind,
  edraOption: z.number().int().min(1).max(10).optional(),
  own: z.object({ name: z.string().regex(/^[a-z0-9_]{1,512}$/), language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/) }).optional(),
}).refine(value => (value.edraOption === undefined) !== (value.own === undefined));

/** One update type's Edra wording, or an own template rechecked with Meta before saving. */
export async function chooseTemplate(value: unknown): Promise<FamilyResult<MessageSettings>> {
  const input = chooseInput.safeParse(value);
  if (!input.success) return invalid();
  const actor = editor(await academyMember(input.data.academyId));
  if (!actor) return forbidden();
  const { own, edraOption } = input.data;
  if (edraOption !== undefined && edraOption > TEMPLATE_LIBRARY[input.data.kind].length) return invalid();
  if (own) {
    const templates = await accountTemplates(input.data.academyId);
    if (!templates.ok) return templates;
    const problem = templateProblem(templates.data.find(entry => entry.name === own.name && entry.language === own.language), input.data.kind);
    if (problem) return fail(problem, PROBLEMS[problem]);
  }
  return settingsAfter(actor.db.rpc("set_parent_message_template", {
    p_academy_id: input.data.academyId, p_kind: input.data.kind, p_edra_option: edraOption ?? null,
    p_own_name: own?.name ?? null, p_own_language: own?.language ?? null,
  } as unknown as Database["public"]["Functions"]["set_parent_message_template"]["Args"]));
}

const wordingInput = z.object({ academyId: z.guid(), set: z.enum(["attendance", "results", "recovery"]), option: z.number().int().min(1).max(10) });

/** One Edra library option for every update type in a matched set. */
export async function chooseWording(value: unknown): Promise<FamilyResult<MessageSettings>> {
  const input = wordingInput.safeParse(value);
  if (!input.success) return invalid();
  const actor = editor(await academyMember(input.data.academyId));
  if (!actor) return forbidden();
  const kinds = TEMPLATE_SETS.find(entry => entry.id === input.data.set)!.kinds;
  if (kinds.some(kindName => input.data.option > TEMPLATE_LIBRARY[kindName].length)) return invalid();
  return settingsAfter(actor.db.rpc("set_parent_message_wording", {
    p_academy_id: input.data.academyId, p_kinds: [...kinds], p_option: input.data.option,
  } as Database["public"]["Functions"]["set_parent_message_wording"]["Args"]));
}

/** Re-checks the own account and its chosen templates now. */
export async function checkSenderNow(academyId: unknown): Promise<FamilyResult<MessageSettings>> {
  if (!z.guid().safeParse(academyId).success) return invalid();
  const actor = editor(await academyMember(academyId as string));
  if (!actor) return forbidden();
  if (!(await checkParentSender(academyId as string).catch(() => false))) return meta();
  return getMessageSettings(academyId);
}
