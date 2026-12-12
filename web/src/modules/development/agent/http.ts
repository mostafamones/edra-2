import "@tanstack/react-start/server-only";

import { z } from "zod";

import { platformOrigin } from "@/lib/routing";

import { cliConfig, localRequest, readMachineJson } from "../cli/grants";
import { rpc } from "../service";
import { authenticateRunner } from "./runners";
import { agentPersonas, agentRuns, endAgentSession, openAgentSession, resolveRun } from "./sessions";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const STATUS: Record<string, number> = {
  invalid_request: 400, invalid_path: 400, unsupported_command: 400, unauthorized: 401, run_unavailable: 404, invalid_target: 404,
  not_found: 404, already_redeemed: 409, conflict: 409, limit: 429, sign_in_failed: 502, unavailable: 503,
};
type Result = { ok: true; data: unknown } | { ok: false; error: string };
const reply = (result: Result) => Response.json(result, { status: result.ok ? 200 : STATUS[result.error] ?? 400, headers });

const logicalId = z.string().regex(/^account:(staff|student):[a-z0-9-]+$/);
const academy = z.string().min(1).max(80).regex(/^[a-z0-9-]+$/);
const inputs = {
  status: z.object({}).strict(),
  academies: z.object({}).strict(),
  personas: z.object({ academy }).strict(),
  open: z.object({
    academy, persona: logicalId, path: z.string().max(1000).nullable().optional(), requestId: z.guid(),
    minutes: z.number().int().min(5).max(120).optional(),
  }).strict(),
  sessions: z.object({}).strict(),
  end: z.object({ sessionId: z.guid() }).strict(),
};
type Command = keyof typeof inputs;
const body = z.object({ command: z.string().min(1).max(40), input: z.unknown().optional() }).strict();

/**
 * GET /api/development/agent/health — identifies an Edra development server with the local agent API. The checkout is
 * found from the listening process by the CLI (SSR runs in workerd, which has no host working directory).
 * Local development app only; no authentication and nothing secret.
 */
export function agentHealthGet(request: Request) {
  if (!cliConfig() || !localRequest(request)) return Response.json({ ok: false, error: "unavailable" }, { status: 404, headers });
  return Response.json({
    ok: true,
    data: { service: "edra-web", staffOrigin: platformOrigin("staff"), studentOrigin: platformOrigin("student") },
  }, { headers });
}

/** POST /api/development/agent/commands — one runner command. Every command re-authenticates the runner. */
export async function agentCommandsPost(request: Request) {
  if (!cliConfig() || !localRequest(request)) return Response.json({ ok: false, error: "unavailable" }, { status: 404, headers });
  const parsed = body.safeParse(await readMachineJson(request, 8192));
  if (!parsed.success) return reply({ ok: false, error: "invalid_request" });
  if (!Object.hasOwn(inputs, parsed.data.command)) return reply({ ok: false, error: "unsupported_command" });
  const command = parsed.data.command as Command;
  const input = inputs[command].safeParse(parsed.data.input ?? {});
  if (!input.success) return reply({ ok: false, error: "invalid_request" });
  const context = await authenticateRunner(request).catch(() => null);
  if (!context) return reply({ ok: false, error: "unauthorized" });
  const { config, runner } = context;
  try {
    switch (command) {
      case "status":
        return reply({ ok: true, data: { runner: { id: runner.id, label: runner.label, createdAt: runner.createdAt, expiresAt: runner.expiresAt }, projectRef: config.projectRef, staffOrigin: platformOrigin("staff"), studentOrigin: platformOrigin("student") } });
      case "academies":
        return reply({ ok: true, data: (await agentRuns(config, runner)).map((run) => ({
          runId: run.id, slug: run.academy_slug, name: run.academy_name, recipe: run.recipe_version, readyAt: run.ready_at,
          refreshedAt: run.refreshed_at, staff: run.staff, students: run.students,
        })) });
      case "personas": {
        const run = await resolveRun(config, runner, (input.data as { academy: string }).academy);
        const personas = run && await agentPersonas(config, run);
        return reply(personas ? { ok: true, data: personas } : { ok: false, error: "run_unavailable" });
      }
      case "open":
        return reply(await openAgentSession(config, runner, input.data as z.infer<typeof inputs.open>));
      case "sessions":
        return reply({ ok: true, data: await rpc(config, "dev_agent_sessions", { p_runner_id: runner.id, p_token_hash: runner.tokenHash, p_project_ref: config.projectRef }) });
      case "end":
        return reply(await endAgentSession(config, runner, (input.data as { sessionId: string }).sessionId));
    }
  } catch {
    console.error("edra.dev_agent.failed", { command, runnerId: runner.id });
    return reply({ ok: false, error: "unavailable" });
  }
}
