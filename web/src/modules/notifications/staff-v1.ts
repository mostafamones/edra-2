import "@tanstack/react-start/server-only";

import { withStaffApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys } from "@/lib/api/http";

import { deviceDeleteQuery, pushDeviceBody, queryEntries } from "./devices";
import { registerStaffPushDevice, unregisterStaffPushDevice, type StaffDeviceError } from "./staff.server";

const DEVICE_METHODS = "POST, DELETE, OPTIONS";

function fail(context: StaffApiContext, code: StaffDeviceError): Response {
  if (code === "validation") return apiError(context, "INVALID_REQUEST");
  if (code === "unauthenticated") return apiError(context, "UNAUTHENTICATED");
  return apiError(context, "SERVICE_UNAVAILABLE");
}

/** POST/DELETE /api/v1/account/push-devices — registers/rotates or unregisters a staff app installation's push token. */
export const accountPushDevices = {
  POST: (request: Request) => withStaffApi(request, DEVICE_METHODS, "write", async (context) => {
    const parsed = pushDeviceBody.safeParse(await readJson(request, 4 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await registerStaffPushDevice(context.authority, {
      platform: parsed.data.platform,
      provider: parsed.data.provider,
      token: parsed.data.token,
      deviceId: parsed.data.device_id,
    });
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data), 201);
  }),
  DELETE: (request: Request) => withStaffApi(request, DEVICE_METHODS, "write", async (context) => {
    const raw = queryEntries(request);
    if (!raw) return apiError(context, "INVALID_REQUEST");
    const parsed = deviceDeleteQuery.safeParse(raw);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await unregisterStaffPushDevice(context.authority, parsed.data.device_id);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data));
  }),
  OPTIONS: (request: Request) => preflight(request, DEVICE_METHODS),
};
