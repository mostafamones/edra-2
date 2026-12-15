import type { SetupStep } from "../../api/studentSetup.ts";

/**
 * Where a student goes once the trusted service reports setup complete (`join` or `done`):
 * - `invitation`: a pending invitation goes to joining, whether or not an academy is already connected.
 * - `joinOptions`: no academy and no invitation: Scan QR code, Paste invite link, Skip for now.
 * - `home`: at least one connected academy.
 * The joining milestone (07) renders these; until then the root shows the temporary signed-in landing.
 */
export type PostSetupDestination = "invitation" | "joinOptions" | "home";

export function postSetupDestination(next: Extract<SetupStep, "join" | "done">, hasPendingInvitation: boolean): PostSetupDestination {
  if (hasPendingInvitation) return "invitation";
  return next === "join" ? "joinOptions" : "home";
}
