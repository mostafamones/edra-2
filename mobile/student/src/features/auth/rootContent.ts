import type { SessionState } from "../../auth/session.ts";

/**
 * What the production root shows for a session state:
 * - `status`: no configuration, restoring, restore failure or an account being torn down.
 * - `signIn`: signed out, and while a sign-in's account is being established (so the form keeps its state).
 * - `signedIn`: an authenticated account: student setup (`SetupHost`), then the post-setup destination.
 */
export type RootContent = "status" | "signIn" | "signedIn";

export function rootContent(state: SessionState, signingIn: boolean): RootContent {
  if (signingIn || state === "signedOut") return "signIn";
  if (state === "authenticated") return "signedIn";
  return "status";
}
