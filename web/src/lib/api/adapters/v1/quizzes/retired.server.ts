import "@tanstack/react-start/server-only";
import { withStaffApi } from "@/lib/api/handler";
import { apiError, preflight } from "@/lib/api/http";

const METHODS = "GET, OPTIONS";

/**
 * The staff quiz reads are retired: quizzes were consolidated into exams, so they never return an
 * exam payload under the old quiz contract. Authenticated staff callers receive 410 ENDPOINT_RETIRED
 * pointing at the exam endpoints; other callers keep the usual authentication errors.
 */
export function quizEndpointRetired(request: Request) {
  return withStaffApi(request, METHODS, "read", async (context) => apiError(context, "ENDPOINT_RETIRED"));
}

export function quizEndpointPreflight(request: Request) {
  return preflight(request, METHODS);
}
