import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const reportAlert = createServerFn({ method: "POST" })
  .validator(z.object({
    id: z.uuid(),
    route: z.string().max(256).regex(/^(?:__root__|\/[\w/$.-]*)$/),
    source: z.string().max(160).regex(/^[a-z0-9/-]+$/),
    message: z.string().max(500).optional(),
    clientError: z.string().max(500).optional(),
    sealedError: z.string().max(4096).optional(),
    online: z.boolean().optional(),
  }))
  .handler(async ({ data }) => {
    const { writeAlertReport } = await import("./write.server");
    return writeAlertReport(data);
  });
