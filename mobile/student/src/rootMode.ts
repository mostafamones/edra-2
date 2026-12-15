export type RootMode = "bootstrap" | "gallery";

/**
 * Production builds always launch the minimal bootstrap screen.
 * Development builds default to the interactive component gallery and can toggle back to bootstrap.
 */
export function resolveRootMode(isDev: boolean, previewBootstrap = false): RootMode {
  if (!isDev) return "bootstrap";
  return previewBootstrap ? "bootstrap" : "gallery";
}
