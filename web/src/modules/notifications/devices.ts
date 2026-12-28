import { z } from "zod";

/** Native push device bodies shared by the student and staff bearer APIs (`/push-devices`). */
const opaque = /^[^\s\p{Cc}]+$/u;

export const pushDeviceBody = z.object({
  platform: z.enum(["ios", "android"]),
  provider: z.enum(["apns", "fcm", "expo"]),
  token: z.string().min(16).max(512).regex(opaque),
  device_id: z.string().min(8).max(128).regex(opaque),
}).strict().refine((value) => (
  value.provider === "expo"
  || (value.platform === "ios" && value.provider === "apns")
  || (value.platform === "android" && value.provider === "fcm")
));

export const deviceDeleteQuery = z.object({
  device_id: z.string().min(8).max(128).regex(opaque),
}).strict();

export const pushDeviceRegistrationSchema = z.object({
  id: z.guid(),
  platform: z.enum(["ios", "android"]),
  provider: z.enum(["apns", "fcm", "expo"]),
  registeredAt: z.string(),
});
export type PushDeviceRegistration = z.infer<typeof pushDeviceRegistrationSchema>;

/** Rejects repeated query keys so `?device_id=a&device_id=b` never picks one silently. */
export function queryEntries(request: Request): Record<string, string> | null {
  const entries = [...new URL(request.url).searchParams.entries()];
  if (new Set(entries.map(([key]) => key)).size !== entries.length) return null;
  return Object.fromEntries(entries);
}
