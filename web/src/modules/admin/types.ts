import { z } from "zod";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

export const adminRoleSchema = z.enum(["developer", "product_manager"]);
export type AdminRole = z.infer<typeof adminRoleSchema>;

export const adminAccessContextSchema = z.discriminatedUnion("authorized", [
  z.object({ authorized: z.literal(false) }),
  z.object({
    authorized: z.literal(true),
    userId: z.guid(),
    role: adminRoleSchema,
    canEditCustomersBilling: z.boolean(),
    canManageAccess: z.boolean(),
  }),
]);
export type AdminAccessContext = z.infer<typeof adminAccessContextSchema>;
export type AuthorizedAdmin = Extract<AdminAccessContext, { authorized: true }>;

export const adminLiveUsersSchema = z.object({
  total: z.number().int().nonnegative(),
  staff: z.number().int().nonnegative(),
  student: z.number().int().nonnegative(),
  windowSeconds: z.number().int().positive(),
  asOf: z.string(),
});
export type AdminLiveUsers = z.infer<typeof adminLiveUsersSchema>;

export const adminOverviewSchema = z.object({
  rangeDays: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  timezone: z.literal("Africa/Cairo"),
  periodStartDate: z.string(),
  periodEndDate: z.string(),
  previousStartDate: z.string(),
  previousEndDate: z.string(),
  asOf: z.string(),
  academiesList: z.array(z.object({ id: z.guid(), name: z.string(), slug: z.string() })),
  accounts: z.object({
    scope: z.enum(["platform", "academy"]),
    currentTotal: z.number().int().nonnegative(),
    periodNew: z.number().int().nonnegative(),
    previousNew: z.number().int().nonnegative(),
    studentLinks: z.number().int().nonnegative().nullable(),
    staffAccounts: z.number().int().nonnegative().nullable(),
  }),
  studentRecords: z.object({
    currentTotal: z.number().int().nonnegative(),
    periodNew: z.number().int().nonnegative(),
    previousNew: z.number().int().nonnegative(),
  }),
  staff: z.object({
    currentTotal: z.number().int().nonnegative(),
    roleBreakdown: z.object({
      owner: z.number().int().nonnegative(),
      head_admin: z.number().int().nonnegative(),
      admin: z.number().int().nonnegative(),
      instructor: z.number().int().nonnegative(),
    }).nullable(),
  }),
  academies: z.object({
    currentTotal: z.number().int().nonnegative(),
    periodNew: z.number().int().nonnegative(),
    previousNew: z.number().int().nonnegative(),
  }),
  sessions: z.object({
    periodTotal: z.number().int().nonnegative(),
    live: z.number().int().nonnegative(),
    ended: z.number().int().nonnegative(),
    previousTotal: z.number().int().nonnegative(),
  }),
  assessments: z.object({
    total: z.number().int().nonnegative(),
    exams: z.object({
      total: z.number().int().nonnegative(),
      draft: z.number().int().nonnegative(),
      published: z.number().int().nonnegative(),
    }),
    assignments: z.object({
      total: z.number().int().nonnegative(),
      draft: z.number().int().nonnegative(),
      published: z.number().int().nonnegative(),
    }),
    periodNew: z.number().int().nonnegative(),
    previousNew: z.number().int().nonnegative(),
  }),
  hoursWatched: z.object({
    trackingStartedAt: z.string(),
    trackingStartDateCairo: z.string(),
    trackingStatus: z.enum(["not_started", "partial", "active"]),
    periodHours: z.number().nonnegative(),
    previousHours: z.number().nonnegative().nullable(),
    coverage: z.object({
      totalVideoAssets: z.number().int().nonnegative(),
      trackedMuxAssets: z.number().int().nonnegative(),
      trackedYoutubeAssets: z.number().int().nonnegative(),
      untrackedYoutubeAssets: z.number().int().nonnegative(),
      otherUntrackedAssets: z.number().int().nonnegative(),
    }),
  }),
  dailyTrend: z.array(z.object({
    date: z.string(),
    academies: z.number().int().nonnegative(),
    accounts: z.number().int().nonnegative(),
    studentRecords: z.number().int().nonnegative(),
    sessions: z.number().int().nonnegative(),
    hoursWatched: z.number().nonnegative(),
  })),
  attention: z.array(z.object({
    kind: z.enum(["missing_billing_quantity", "overdue_follow_up", "api_error_spike"]),
    academyId: z.guid().nullable(),
    academyName: z.string().nullable(),
    detail: z.string(),
  })),
});
const seriesCounts = {
  accounts: z.number().int().nonnegative(),
  academies: z.number().int().nonnegative(),
  studentRecords: z.number().int().nonnegative(),
  sessions: z.number().int().nonnegative(),
  assessments: z.number().int().nonnegative(),
};

export const adminOverviewSeriesSchema = z.object({
  asOf: z.string(),
  today: z.string(),
  daily: z.array(z.object({ date: z.string(), ...seriesCounts, hoursWatched: z.number().nonnegative() })),
  hourly: z.array(z.object({ hour: z.string(), ...seriesCounts })),
  activeAccounts: z.object({
    d1: z.number().int().nonnegative(),
    d7: z.number().int().nonnegative(),
    d30: z.number().int().nonnegative(),
    d90: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  mrr: z.array(z.object({
    currency: z.string(),
    now: z.number().int().nonnegative(),
    d1: z.number().int().nonnegative(),
    d7: z.number().int().nonnegative(),
    d30: z.number().int().nonnegative(),
    d90: z.number().int().nonnegative(),
    academies: z.number().int().nonnegative(),
  })),
});
export type AdminOverviewSeries = z.infer<typeof adminOverviewSeriesSchema>;

const windowCounts = z.object({ d1: z.number().nonnegative(), d7: z.number().nonnegative(), d30: z.number().nonnegative(), d90: z.number().nonnegative() });

export const adminAcademyActivitySchema = z.array(z.object({
  academyId: z.guid(),
  name: z.string(),
  students: z.number().int().nonnegative(),
  staff: z.number().int().nonnegative(),
  sessions: windowCounts,
  hours: windowCounts,
  lastSessionAt: z.string().nullable(),
}));
export type AdminAcademyActivity = z.infer<typeof adminAcademyActivitySchema>;

/** `academyActivity` is null when the overview is filtered to one academy. */
export type AdminOverview = z.infer<typeof adminOverviewSchema> & { series: AdminOverviewSeries; academyActivity: AdminAcademyActivity | null };

export const customerStatusSchema = z.enum(["prospect", "trial", "active", "paused", "churned"]);
export type CustomerStatus = z.infer<typeof customerStatusSchema>;

export const planKindSchema = z.enum(["flat_monthly", "per_student_monthly", "combined_monthly"]);
export type PlanKind = z.infer<typeof planKindSchema>;

export const monthlyFeeSchema = z.object({
  label: z.string().trim().min(1).max(100),
  amountMinor: z.number().int().min(0).max(2_000_000_000),
});
export const billingChargeKindSchema = z.enum(["fee", "order"]);
export type BillingChargeKind = z.infer<typeof billingChargeKindSchema>;

export const billingEstimateSchema = z.object({
  asOfDate: z.string(),
  status: z.enum(["available", "unavailable"]),
  reason: z.enum(["ok", "no_plan", "missing_confirmed_quantity"]),
  currency: z.string().nullable(),
  monthlyMinor: z.number().int().nonnegative().nullable(),
  term: z.object({
    id: z.guid(),
    planKind: planKindSchema,
    currency: z.string(),
    amountMinor: z.number().int().nonnegative(),
    studentRateMinor: z.number().int().nonnegative().nullish(),
    monthlyFees: z.array(monthlyFeeSchema).optional(),
    effectiveDate: z.string(),
  }).nullable(),
  quantity: z.object({
    id: z.guid(),
    quantity: z.number().int().nonnegative(),
    effectiveDate: z.string(),
    operatorId: z.guid().nullable(),
    operatorName: z.string().nullable(),
  }).nullable(),
});
export type BillingEstimate = z.infer<typeof billingEstimateSchema>;

export const adminCustomerListSchema = z.object({
  total: z.number().int().nonnegative(),
  asOfDate: z.string(),
  currencyTotals: z.array(z.object({
    currency: z.string(),
    totalMonthlyMinor: z.number().int().nonnegative(),
    estimatedAcademyCount: z.number().int().nonnegative(),
    missingQuantityCount: z.number().int().nonnegative(),
    billedStudentCount: z.number().int().nonnegative(),
    billedStudentMonthlyMinor: z.number().int().nonnegative(),
  })),
  items: z.array(z.object({
    academyId: z.guid(),
    name: z.string(),
    slug: z.string(),
    createdAt: z.string(),
    customerStatus: customerStatusSchema,
    businessContactName: z.string().nullable(),
    followUpAt: z.string().nullable(),
    activeStudents: z.number().int().nonnegative(),
    activeStaff: z.number().int().nonnegative(),
    estimate: billingEstimateSchema,
  })),
});
export type AdminCustomerList = z.infer<typeof adminCustomerListSchema>;

const auditFieldScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const changedFieldsSchema = z.record(
  z.string(),
  z.union([auditFieldScalarSchema, z.record(z.string(), auditFieldScalarSchema)]),
);

export const adminCustomerDetailSchema = z.object({
  academy: z.object({
    id: z.guid(),
    name: z.string(),
    slug: z.string(),
    icon: z.string(),
    subject: z.string(),
    createdAt: z.string(),
  }),
  customer: z.object({
    status: customerStatusSchema,
    businessContactName: z.string().nullable(),
    businessContactPhone: z.string().nullable(),
    businessContactEmail: z.string().nullable(),
    followUpAt: z.string().nullable(),
    followUpNote: z.string().nullable(),
    updatedAt: z.string().nullable(),
  }),
  usage: z.object({
    activeStudents: z.number().int().nonnegative(),
    linkedStudents: z.number().int().nonnegative(),
    staffCount: z.number().int().nonnegative(),
    openAcademicYearStart: z.number().int().nullable(),
    sessions30d: z.number().int().nonnegative(),
    assessmentsTotal: z.number().int().nonnegative(),
    hoursWatched30d: z.number().nonnegative(),
  }),
  currentEstimate: billingEstimateSchema,
  historicalEstimate: billingEstimateSchema,
  terms: z.array(z.object({
    id: z.guid(),
    planKind: planKindSchema,
    currency: z.string(),
    amountMinor: z.number().int().nonnegative(),
    studentRateMinor: z.number().int().nonnegative().nullish(),
    monthlyFees: z.array(monthlyFeeSchema).optional(),
    effectiveDate: z.string(),
    note: z.string().nullable(),
    createdBy: z.guid().nullable(),
    createdByName: z.string().nullable(),
    createdAt: z.string(),
  })),
  charges: z.array(z.object({
    id: z.number(),
    kind: billingChargeKindSchema,
    label: z.string(),
    currency: z.string(),
    amountMinor: z.number().int().positive(),
    effectiveDate: z.string(),
    recordedAt: z.string(),
    actorName: z.string().nullable(),
  })).optional(),
  quantities: z.array(z.object({
    id: z.guid(),
    quantity: z.number().int().nonnegative(),
    effectiveDate: z.string(),
    operatorId: z.guid().nullable(),
    operatorName: z.string().nullable(),
    note: z.string().nullable(),
    createdAt: z.string(),
  })),
  notes: z.array(z.object({
    id: z.guid(),
    kind: z.enum(["note", "follow_up"]),
    body: z.string(),
    dueAt: z.string().nullable(),
    completedAt: z.string().nullable(),
    completedBy: z.guid().nullable(),
    createdBy: z.guid().nullable(),
    createdByName: z.string().nullable(),
    createdAt: z.string(),
  })),
  history: z.array(z.object({
    id: z.number(),
    actorId: z.guid().nullable(),
    actorName: z.string().nullable(),
    action: z.string(),
    changedFields: changedFieldsSchema,
    occurredAt: z.string(),
  })),
  todayCairo: z.string(),
});
export type AdminCustomerDetail = z.infer<typeof adminCustomerDetailSchema>;

export const adminAccessListSchema = z.object({
  admins: z.array(z.object({
    userId: z.guid(),
    displayName: z.string().nullable(),
    role: adminRoleSchema,
    canEditCustomersBilling: z.boolean(),
    canManageAccess: z.boolean(),
    revokedAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })),
  events: z.array(z.object({
    id: z.number(),
    actorId: z.guid().nullable(),
    actorName: z.string().nullable(),
    targetUserId: z.guid(),
    targetName: z.string().nullable(),
    action: z.enum(["granted", "updated", "revoked", "restored"]),
    changedFields: changedFieldsSchema,
    occurredAt: z.string(),
  })),
});
export type AdminAccessList = z.infer<typeof adminAccessListSchema>;

export type AdminApiHealthData = import("@/lib/cloudflare/analytics.server").ApiHealthResult & {
  academiesList: { id: string; name: string; slug: string }[];
};

export type AdminErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "validation"
  | "last_access_manager"
  | "unavailable";

export type AdminActionResult<T = { ok: true }> =
  | { ok: true; value: T }
  | { ok: false; code: AdminErrorCode; message: string };

export const CUSTOMER_STATUS_LABELS: Record<CustomerStatus, string> = {
  prospect: "Prospect",
  trial: "Trial",
  active: "Active",
  paused: "Paused",
  churned: "Churned",
};

export const PLAN_KIND_LABELS: Record<PlanKind, string> = {
  flat_monthly: "Flat monthly",
  per_student_monthly: "Per student / month",
  combined_monthly: "Flat + per student",
};

export function formatPlanRate(term: NonNullable<BillingEstimate["term"]>) {
  const amount = formatMoneyMinor(term.amountMinor, term.currency);
  if (term.planKind === "combined_monthly" && term.studentRateMinor != null) {
    return `${amount} + ${formatMoneyMinor(term.studentRateMinor, term.currency)}/student`;
  }
  return amount;
}

export const CURRENCY_OPTIONS = ["EGP", "USD", "SAR", "AED", "EUR"] as const;

const cairoDateDisplay = new Intl.DateTimeFormat("en-GB", {
  timeZone: ACADEMY_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});

const cairoDateTimeDisplay = new Intl.DateTimeFormat("en-GB", {
  timeZone: ACADEMY_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatCairoDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return cairoDateDisplay.format(new Date(Date.UTC(y, m - 1, d, 12, 0)));
  }
  return cairoDateDisplay.format(new Date(value));
}

export function formatCairoDateTime(value: string): string {
  return cairoDateTimeDisplay.format(new Date(value));
}

export function formatMoneyMinor(minor: number, currency: string): string {
  try {
    const fmt = new Intl.NumberFormat("en-US", { style: "currency", currency });
    const fractionDigits = fmt.resolvedOptions().maximumFractionDigits ?? 2;
    return fmt.format(minor / Math.pow(10, fractionDigits));
  } catch {
    return `${currency} ${(minor / 100).toFixed(2)}`;
  }
}
