import "@tanstack/react-start/server-only";
import { z } from "zod";
import { setTelemetryRouteGroup } from "@/lib/server/request";
import { adminErrorCodeFromDb, isAdminAuthError, requireAdminAccessManager, requireAdminBillingEdit } from "./auth.server";
import { customerStatusSchema, planKindSchema, adminRoleSchema, monthlyFeeSchema, billingChargeKindSchema, type AdminActionResult } from "./types";

const updateCustomerSchema = z.object({
  academyId: z.guid(),
  status: customerStatusSchema,
  contactName: z.string().max(120).nullable().optional(),
  contactPhone: z.string().max(40).nullable().optional(),
  contactEmail: z.string().max(160).nullable().optional(),
  followUpAt: z.string().nullable().optional(),
  followUpNote: z.string().max(500).nullable().optional(),
});

const addNoteSchema = z.object({
  academyId: z.guid(),
  kind: z.enum(["note", "follow_up"]),
  body: z.string().trim().min(1).max(4000),
  dueAt: z.string().nullable().optional(),
});

const completeFollowUpSchema = z.object({
  academyId: z.guid(),
  noteId: z.guid(),
});

const recordTermSchema = z.object({
  academyId: z.guid(),
  planKind: planKindSchema,
  studentRateMinor: z.number().int().min(0).max(2_000_000_000).nullable().default(null),
  monthlyFees: z.array(monthlyFeeSchema).max(20).default([]),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/),
  amountMinor: z.number().int().min(0).max(2_000_000_000),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(500).nullable().optional(),
});

const recordChargeSchema = z.object({
  academyId: z.guid(),
  kind: billingChargeKindSchema,
  label: z.string().trim().min(1).max(100),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/),
  amountMinor: z.number().int().min(1).max(2_000_000_000),
  effectiveDate: z.iso.date(),
  requestId: z.guid(),
});

const confirmQuantitySchema = z.object({
  academyId: z.guid(),
  quantity: z.number().int().min(0).max(1_000_000),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(500).nullable().optional(),
});

const grantAccessSchema = z.object({
  targetUserId: z.guid(),
  role: adminRoleSchema,
  canEditCustomersBilling: z.boolean(),
  canManageAccess: z.boolean(),
});

const revokeAccessSchema = z.object({
  targetUserId: z.guid(),
});

const MESSAGES = {
  unauthenticated: "Sign in to continue.",
  forbidden: "You do not have permission for this action.",
  not_found: "Target record was not found.",
  validation: "Check the entered fields and try again.",
  last_access_manager: "At least one active access manager must remain.",
  unavailable: "Could not save changes. Please retry.",
} as const;

async function runAction<T>(fn: () => Promise<T>): Promise<AdminActionResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    if (isAdminAuthError(error)) {
      return { ok: false, code: error.code, message: error.message };
    }
    if (error instanceof z.ZodError) {
      return { ok: false, code: "validation", message: MESSAGES.validation };
    }
    const msg = error instanceof Error ? error.message : undefined;
    const code = adminErrorCodeFromDb(msg);
    return { ok: false, code, message: MESSAGES[code] };
  }
}

export async function updateCustomerDetails(value: unknown): Promise<AdminActionResult> {
  setTelemetryRouteGroup("admin.customers.update");
  return runAction(async () => {
    const input = updateCustomerSchema.parse(value);
    const { db } = await requireAdminBillingEdit();
    const { error } = await db.rpc("admin_update_customer", {
      p_academy_id: input.academyId,
      p_status: input.status,
      p_contact_name: input.contactName ?? undefined,
      p_contact_phone: input.contactPhone ?? undefined,
      p_contact_email: input.contactEmail ?? undefined,
      p_follow_up_at: input.followUpAt ?? undefined,
      p_follow_up_note: input.followUpNote ?? undefined,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}

export async function addCustomerNote(value: unknown): Promise<AdminActionResult<{ id: string }>> {
  setTelemetryRouteGroup("admin.customers.note");
  return runAction(async () => {
    const input = addNoteSchema.parse(value);
    const { db } = await requireAdminBillingEdit();
    const { data, error } = await db.rpc("admin_add_customer_note", {
      p_academy_id: input.academyId,
      p_kind: input.kind,
      p_body: input.body,
      p_due_at: input.dueAt ?? undefined,
    });
    if (error) throw new Error(error.message);
    return z.object({ id: z.guid() }).parse(data);
  });
}

export async function completeCustomerFollowUp(value: unknown): Promise<AdminActionResult> {
  setTelemetryRouteGroup("admin.customers.follow-up");
  return runAction(async () => {
    const input = completeFollowUpSchema.parse(value);
    const { db } = await requireAdminBillingEdit();
    const { error } = await db.rpc("admin_complete_customer_follow_up", {
      p_academy_id: input.academyId,
      p_note_id: input.noteId,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}

export async function recordBillingTerm(value: unknown): Promise<AdminActionResult<{ id: string }>> {
  setTelemetryRouteGroup("admin.billing.term");
  return runAction(async () => {
    const input = recordTermSchema.parse(value);
    const { db } = await requireAdminBillingEdit();
    const { data, error } = await db.rpc("admin_record_billing_term", {
      p_academy_id: input.academyId,
      p_plan_kind: input.planKind,
      p_currency: input.currency.toUpperCase(),
      p_amount_minor: input.amountMinor,
      p_effective_date: input.effectiveDate,
      p_note: input.note ?? null,
      p_student_rate_minor: input.studentRateMinor,
      p_monthly_fees: input.monthlyFees,
    });
    if (error) throw new Error(error.message);
    return z.object({ id: z.guid() }).parse(data);
  });
}

export async function recordBillingCharge(value: unknown): Promise<AdminActionResult<{ id: number }>> {
  setTelemetryRouteGroup("admin.billing.charge");
  return runAction(async () => {
    const input = recordChargeSchema.parse(value);
    const { db } = await requireAdminBillingEdit();
    const { data, error } = await db.rpc("admin_record_billing_charge", {
      p_academy_id: input.academyId,
      p_kind: input.kind,
      p_label: input.label,
      p_currency: input.currency.toUpperCase(),
      p_amount_minor: input.amountMinor,
      p_effective_date: input.effectiveDate,
      p_request_id: input.requestId,
    });
    if (error) throw new Error(error.message);
    return z.object({ id: z.number() }).parse(data);
  });
}

export async function confirmBillingQuantity(value: unknown): Promise<AdminActionResult<{ id: string }>> {
  setTelemetryRouteGroup("admin.billing.quantity");
  return runAction(async () => {
    const input = confirmQuantitySchema.parse(value);
    const { db } = await requireAdminBillingEdit();
    const { data, error } = await db.rpc("admin_confirm_billing_quantity", {
      p_academy_id: input.academyId,
      p_quantity: input.quantity,
      p_effective_date: input.effectiveDate,
      p_note: input.note ?? undefined,
    });
    if (error) throw new Error(error.message);
    return z.object({ id: z.guid() }).parse(data);
  });
}

export async function grantPlatformAccess(value: unknown): Promise<AdminActionResult> {
  setTelemetryRouteGroup("admin.access.grant");
  return runAction(async () => {
    const input = grantAccessSchema.parse(value);
    const { db } = await requireAdminAccessManager();
    const { error } = await db.rpc("admin_grant_platform_access", {
      p_target_user_id: input.targetUserId,
      p_role: input.role,
      p_can_edit_customers_billing: input.canEditCustomersBilling,
      p_can_manage_access: input.canManageAccess,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}

export async function revokePlatformAccess(value: unknown): Promise<AdminActionResult> {
  setTelemetryRouteGroup("admin.access.revoke");
  return runAction(async () => {
    const input = revokeAccessSchema.parse(value);
    const { db } = await requireAdminAccessManager();
    const { error } = await db.rpc("admin_revoke_platform_access", {
      p_target_user_id: input.targetUserId,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
}
