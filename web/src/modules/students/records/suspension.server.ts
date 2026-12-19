import "@tanstack/react-start/server-only";

import { previewStudentSuspensionAs, setStudentSuspensionAs } from "./suspension-operations.server";

/** Cookie (web) entry points; the bearer API calls the `…As(authority, …)` operations directly. */
export async function previewStudentSuspension(value: unknown) {
  return previewStudentSuspensionAs(undefined, value);
}

export async function setStudentSuspension(value: unknown) {
  return setStudentSuspensionAs(undefined, value);
}
