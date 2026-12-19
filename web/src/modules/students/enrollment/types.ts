import { z } from "zod";

/** 32 random bytes in base64url. Matches the database check on student invite tokens. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isStudentInviteToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export const academySchema = z.object({ id: z.guid(), name: z.string(), slug: z.string(), icon: z.string() });

export const slotSchema = z.object({ weekday: z.number().int(), startsAt: z.string(), location: z.string().nullable() });

const groupSchema = z.object({ id: z.guid(), name: z.string(), full: z.boolean(), seatsLeft: z.number().int().nullable(), slots: z.array(slotSchema) });

export const programSchema = z.object({
  levelId: z.string(),
  levelName: z.string(),
  trackId: z.guid().nullable(),
  trackName: z.string().nullable(),
  groups: z.array(groupSchema),
});

const studentSchema = z.object({
  fullName: z.string(),
  levelName: z.string().nullable(),
  trackName: z.string().nullable(),
  groupName: z.string().nullable(),
  // Current code while the academy has student codes enabled; only on existing-record confirmation.
  studentCode: z.string().nullable().optional(),
});

/** Known account details offered to a signed-in first-time student on the booking form. */
const prefillSchema = z.object({
  fullName: z.string().nullable(),
  studentPhone: z.string(),
  parentPhone: z.string().nullable(),
  levelId: z.string(),
});

export type BookingPrefill = z.infer<typeof prefillSchema>;

const responseSchema = z.discriminatedUnion("result", [
  z.object({ result: z.literal("connected"), academy: academySchema }),
  // confirmation: opaque fingerprint of this resolution, required by the reviewed (native) completion.
  z.object({ result: z.literal("existing"), academy: academySchema, student: studentSchema, confirmation: z.string().optional() }),
  // groupOptional is false only when booking settings require a group; the ordinary invite omits it.
  z.object({
    result: z.literal("enroll"), academy: academySchema, returning: z.boolean(), programs: z.array(programSchema),
    groupOptional: z.boolean().default(true), confirmation: z.string().optional(),
  }),
  // Booking entry for a first-time student: register through the public form instead.
  z.object({ result: z.literal("form"), academy: academySchema, prefill: prefillSchema.optional() }),
  z.object({ result: z.literal("staff_help"), academy: academySchema, reason: z.enum(["archived", "conflict", "details"]) }),
  z.object({ result: z.enum(["closed", "unavailable", "level_unavailable", "group_full", "invalid_choice", "changed"]), academy: academySchema }),
  z.object({ result: z.enum(["invalid", "unverified", "setup_required", "unauthenticated"]) }),
]);

export type EnrollmentProgram = z.infer<typeof programSchema>;
export type EnrollmentAcademy = z.infer<typeof academySchema>;

/** Renames each response variant's `result` to `kind`. */
type AsState<R> = R extends { result: infer K } ? Omit<R, "result"> & { kind: K } : never;

/** What academy onboarding may show. `none` means no pending invite; `error` a failed request. */
export type StudentJoinState = { kind: "none" } | { kind: "error" } | AsState<z.infer<typeof responseSchema>>;

export function parseStudentJoinState(value: unknown): StudentJoinState {
  const parsed = responseSchema.safeParse(value);
  if (!parsed.success) return { kind: "error" };
  const { result, ...rest } = parsed.data;
  return { kind: result, ...rest } as StudentJoinState;
}

/** States after which the pending invite cannot lead anywhere and is cleared. */
export function isTerminalJoinState(state: StudentJoinState) {
  return state.kind === "connected" || state.kind === "invalid";
}

export const enrollmentSettingsSchema = z.object({
  enrollmentOpen: z.boolean(),
  inviteToken: z.string().nullable(),
  canManage: z.boolean(),
});

export type EnrollmentSettings = Omit<z.infer<typeof enrollmentSettingsSchema>, "inviteToken"> & { link: string | null };

export const studentAcademySchema = z.object({
  academy: academySchema,
  startYear: z.number().nullable(),
  // not_started: the open year's student learning has not been started by a manager yet.
  access: z.enum(["active", "suspended", "not_started", "no_current_year"]),
  record: z.object({
    fullName: z.string(),
    levelName: z.string().nullable(),
    trackName: z.string().nullable(),
    groupName: z.string().nullable(),
    participationType: z.enum(["in_person", "online_only"]),
  }).nullable(),
});

export type StudentAcademy = z.infer<typeof studentAcademySchema>;
export type StudentAcademyAccess = StudentAcademy["access"];
