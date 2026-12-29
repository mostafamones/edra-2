import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  saveTimeFormat as saveTimeFormatServer,
  saveWeekStart as saveWeekStartServer,
  saveDesktopAlert as saveDesktopAlertServer,
} from "./preference-actions.server";

const saveTimeFormatFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ value: z.unknown() }))
  .handler(({ data }) => saveTimeFormatServer(data.value as Parameters<typeof saveTimeFormatServer>[0]));

export async function saveTimeFormat(value: Parameters<typeof saveTimeFormatServer>[0]): Promise<Awaited<ReturnType<typeof saveTimeFormatServer>>> {
  return saveTimeFormatFn({ data: { value } });
}

const saveWeekStartFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ value: z.unknown() }))
  .handler(({ data }) => saveWeekStartServer(data.value as Parameters<typeof saveWeekStartServer>[0]));

export async function saveWeekStart(value: Parameters<typeof saveWeekStartServer>[0]): Promise<Awaited<ReturnType<typeof saveWeekStartServer>>> {
  return saveWeekStartFn({ data: { value } });
}

const saveDesktopAlertFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ value: z.unknown() }))
  .handler(({ data }) => saveDesktopAlertServer(data.value as Parameters<typeof saveDesktopAlertServer>[0]));

export async function saveDesktopAlert(value: Parameters<typeof saveDesktopAlertServer>[0]): Promise<Awaited<ReturnType<typeof saveDesktopAlertServer>>> {
  return saveDesktopAlertFn({ data: { value } });
}
