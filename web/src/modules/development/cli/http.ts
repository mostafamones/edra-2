import "@tanstack/react-start/server-only";

import { z } from "zod";

import { catalogue, runCommand } from "./commands";
import { authenticateCli, cliConfig, localRequest, readMachineJson } from "./grants";
import { statusOf, type CliResult } from "./results";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const body = z.object({
  command: z.string().min(1).max(80), input: z.unknown().optional(), apply: z.boolean().default(false),
  academy: z.string().min(1).max(100).optional(),
}).strict();
const reply = (result: CliResult) => Response.json(result, { status: statusOf(result), headers });

/** GET /api/development/cli/commands — the operation catalogue (local development app only). */
export function cliCatalogueGet(request: Request) {
  if (!cliConfig() || !localRequest(request)) return Response.json({ ok: false, error: "unavailable" }, { status: 404, headers });
  return Response.json({ ok: true, data: catalogue() }, { headers });
}

/** POST /api/development/cli/commands — one typed operation for the presented grant, in the academy it names. */
export async function cliCommandsPost(request: Request) {
  if (!cliConfig() || !localRequest(request)) return Response.json({ ok: false, error: "unavailable" }, { status: 404, headers });
  // Avatar sources are base64 encoded in the typed JSON request. Keep the bound finite while allowing
  // the documented 900 KB avatar input plus JSON/base64 overhead.
  const parsed = body.safeParse(await readMachineJson(request, 2_000_000));
  if (!parsed.success) return reply({ ok: false, error: "invalid_request" });
  const auth = await authenticateCli(request, parsed.data.academy).catch(() => null);
  if (!auth) return reply({ ok: false, error: "unauthorized" });
  if (!auth.ok) return reply(auth);
  const { context } = auth;
  try {
    return reply(await runCommand(context, parsed.data.command, parsed.data.input, parsed.data.apply));
  } catch {
    // Provider failures never fall back to other authority or echo internals.
    console.error("edra.dev_cli.failed", { command: parsed.data.command, grantId: context.grant.id });
    return reply({ ok: false, error: "unavailable" });
  }
}
