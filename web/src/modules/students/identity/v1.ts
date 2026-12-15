import "@tanstack/react-start/server-only";

import { withStudentApi } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";

import { idCard, readMyStudentCards } from "./cards";

const READ = "GET, OPTIONS";

/**
 * GET /api/v1/student/ids — the caller's student IDs, one per connected academy with a current-year
 * record (suspended and not-yet-started included), documented in docs/api/student-home.openapi.yaml.
 * The account comes from the bearer session only; the request takes no academy, record or student id.
 */
export const ids = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const cards = await readMyStudentCards(context.authority.db);
    if (!cards) return apiError(context, "SERVICE_UNAVAILABLE");
    return apiJson(context, { ids: snakeKeys(cards.map(idCard).filter((card) => card !== null)) });
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
