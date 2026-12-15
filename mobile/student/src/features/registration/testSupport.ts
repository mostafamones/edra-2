import type { RegistrationService, SignupChallenge } from "../../auth/registration.ts";
import type { Clock } from "../../core/clock.ts";

export const START = Date.parse("2026-12-15T10:00:00.000Z");

/** A manual clock: timers run only when `advance` passes them. */
export function fakeClock() {
  let now = START;
  let next = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: Clock = {
    now: () => now,
    setTimeout: (run, ms) => {
      next += 1;
      timers.set(next, { at: now + ms, run });
      return next;
    },
    clearTimeout: (handle) => void timers.delete(handle as number),
  };
  return {
    clock,
    get pending() {
      return timers.size;
    },
    async advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now && timers.delete(id)) timer.run();
      }
      await flush();
    },
  };
}

export async function flush(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

export const challenge = (overrides: Partial<SignupChallenge> = {}): SignupChallenge => ({
  id: "c-1",
  claim: "claim-secret-1",
  phone: "+201001234567",
  link: "https://wa.me/201000000000?text=EDRA-A-ABCDEFGHJKLM",
  expiresAt: new Date(START + 10 * 60_000).toISOString(),
  retryAt: new Date(START + 15_000).toISOString(),
  ...overrides,
});

type Call = [method: string, input: unknown];

/** A scripted service: every method succeeds unless overridden; calls are recorded in order. */
export function scriptedService(overrides: Partial<RegistrationService> = {}) {
  const calls: Call[] = [];
  const defaults: RegistrationService = {
    startSignup: async () => ({ ok: true, value: challenge() }),
    readSignup: async () => ({ ok: true, value: "pending" }),
    completeSignup: async () => ({ ok: true, value: { phone: "+201001234567" } }),
    startCodeSignup: async () => ({ ok: true, value: null }),
    resendSignupCode: async () => ({ ok: true, value: null }),
    verifySignupCode: async () => ({ ok: true, value: null }),
    requestRecoveryCode: async () => ({ ok: true, value: null }),
    verifyRecoveryCode: async () => ({ ok: true, value: { handle: "grant-1" } }),
    completeRecovery: async () => ({ ok: true, value: { otherSessionsSignedOut: true } }),
    discardRecovery: async () => {},
  };
  const merged = { ...defaults, ...overrides };
  const service = Object.fromEntries(
    Object.entries(merged).map(([name, method]) => [
      name,
      (...args: unknown[]) => {
        calls.push([name, args.length > 1 ? args : args[0]]);
        return (method as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  ) as unknown as RegistrationService;
  return { service, calls, names: () => calls.map(([name]) => name) };
}
