import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const loadDevCliConsent = createServerFn({ method: "GET" })
  .validator(z.object({ query: z.string().max(1100) }))
  .handler(async ({ data }) => (await import("@/modules/development/server")).loadCliConsent(data.query));
