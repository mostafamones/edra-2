import "@tanstack/react-start/server-only";

import type { Authority } from "@/lib/supabase/authority";

import { pushDeviceRegistrationSchema, type PushDeviceRegistration } from "./devices";

/**
 * Staff app native push device lifecycle for the bearer `/api/v1/account/push-devices` contract.
 * Runs as the caller; the database binds the device to `auth.uid()` and refuses inactive sessions.
 */

export type StaffDeviceError = "validation" | "unauthenticated" | "unavailable";
export type StaffDeviceResult<T> = { ok: true; data: T } | { ok: false; code: StaffDeviceError };

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
const rpc = (db: Authority["db"], name: string, args: Record<string, unknown>) =>
  (db.rpc as unknown as (n: string, a: Record<string, unknown>) => PromiseLike<RpcResult>)(name, args);

function mapError(error: { code?: string; message?: string }): StaffDeviceError {
  if (error.code === "EDRA_SESSION_INACTIVE" || error.message === "not_authenticated") return "unauthenticated";
  if (error.message === "validation") return "validation";
  return "unavailable";
}

export async function registerStaffPushDevice(
  authority: Authority,
  input: { platform: "ios" | "android"; provider: "apns" | "fcm" | "expo"; token: string; deviceId: string },
): Promise<StaffDeviceResult<PushDeviceRegistration>> {
  try {
    const { data, error } = await rpc(authority.db, "register_staff_push_device", {
      p_platform: input.platform,
      p_provider: input.provider,
      p_token: input.token,
      p_device_id: input.deviceId,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = pushDeviceRegistrationSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function unregisterStaffPushDevice(authority: Authority, deviceId: string): Promise<StaffDeviceResult<{ removed: boolean }>> {
  try {
    const { data, error } = await rpc(authority.db, "unregister_staff_push_device", { p_device_id: deviceId });
    if (error) return { ok: false, code: mapError(error) };
    return { ok: true, data: { removed: Boolean(data) } };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}
