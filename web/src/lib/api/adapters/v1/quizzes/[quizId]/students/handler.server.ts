import "@tanstack/react-start/server-only";
import { quizEndpointPreflight, quizEndpointRetired } from "@/lib/api/adapters/v1/quizzes/retired.server";

/** Retired with the consolidation of quizzes into exams (410 ENDPOINT_RETIRED); see docs/api/quizzes.openapi.yaml. */
export function GET(request: Request) {
  return quizEndpointRetired(request);
}

export function OPTIONS(request: Request) {
  return quizEndpointPreflight(request);
}
