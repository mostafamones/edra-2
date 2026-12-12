import { createServerFn } from "@tanstack/react-start";

import type { ParentChallenge, ParentStatus, SignupChallenge, SignupCompletion, SignupStatus, VerificationResult } from "./types";

const unavailable = { ok: false as const, error: "unavailable" };

const startSignupFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => (await import("./server")).startSignupVerification(data));
const readSignupFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => (await import("./server")).readSignupVerification(data));
const completeSignupFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => (await import("./server")).completeSignupVerification(data));
const startParentFn = createServerFn({ method: "POST" })
  .validator((phone: unknown) => phone)
  .handler(async ({ data }) => (await import("./server")).startParentVerification(data));
const cancelParentFn = createServerFn({ method: "POST" })
  .validator((id: unknown) => id)
  .handler(async ({ data }) => (await import("./server")).cancelParentVerification(data));
const readParentFn = createServerFn({ method: "POST" })
  .handler(async () => (await import("./server")).readParentVerification());

async function call<T>(run: () => Promise<VerificationResult<T>>): Promise<VerificationResult<T>> {
  try { return await run(); } catch { return unavailable; }
}

export const startSignupVerification = (input: { phone: string; fullName: string }) => call<SignupChallenge>(() => startSignupFn({ data: input }));
export const readSignupVerification = (id: string, claim: string) => call<SignupStatus>(() => readSignupFn({ data: { id, claim } }));
export const completeSignupVerification = (input: { id: string; claim: string; password: string }) => call<SignupCompletion>(() => completeSignupFn({ data: input }));
export const startParentVerification = (phone: string) => call<ParentChallenge>(() => startParentFn({ data: phone }));
export const readParentVerification = () => call<ParentStatus>(() => readParentFn());
export const cancelParentVerification = (id: string) => call<boolean>(() => cancelParentFn({ data: id }));
