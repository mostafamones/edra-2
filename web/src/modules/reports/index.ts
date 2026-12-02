import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const reportAlert = createServerFn({ method: "POST" })
  .validator(z.object({
    id: z.uuid(),
    route: z.string().max(256).regex(/^(?:__root__|\/[\w/$.-]*)$/),
    source: z.string().max(160).regex(/^[a-z0-9/-]+$/),
  }))
  .handler(async ({ data }) => {
    const { writeAlertReport } = await import("./write.server");
    return writeAlertReport(data);
  });
