import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const loadDevAgentConsent = createServerFn({ method: "GET" })
  .validator(z.object({ query: z.string().max(1200) }))
  .handler(async ({ data }) => (await import("@/modules/development/server")).loadAgentConsent(data.query));
