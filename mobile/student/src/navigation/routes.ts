import type { PreviewSetupScenario } from "../dev/samples.ts";
import type { IntakeEvent } from "../links/intake.ts";

/**
 * Typed root stack. Route params carry identifiers only, never tokens or account data: secrets stay in the
 * secure stores, and screens re-read authority-checked state when they mount.
 */
export type RootStackParamList = {
  /**
   * Production root: session restore status, sign-in, student setup or the signed-in landing (`RootScreen`).
   * Account creation and recovery are pushed above it; later milestones replace the landing with the shell.
   */
  Bootstrap: undefined;
  /**
   * Account creation and password recovery, pushed above `Bootstrap` while signed out. Reachable only when
   * a registration service is bound. No params: the phone hand-off lives in memory (`AuthHandoff`).
   */
  CreateAccount: undefined;
  RecoverPassword: undefined;
  /** Development-only routes; registered only when `__DEV__`. */
  DevHub: undefined;
  DevGallery: undefined;
  DevRouteProbe: { depth: number };
  DevInvitation: undefined;
  DevSignIn: undefined;
  DevCreateAccount: undefined;
  DevRecoverPassword: undefined;
  DevSetupScenarios: undefined;
  /** A preview scenario id from `PREVIEW_SETUP.scenarios`; no account data. */
  DevSetup: { scenario: PreviewSetupScenario };
};

export type RouteName = keyof RootStackParamList;

export type NavigationTarget = { [K in RouteName]: undefined extends RootStackParamList[K]
  ? { name: K; params?: RootStackParamList[K] }
  : { name: K; params: RootStackParamList[K] } }[RouteName];

export const PRODUCTION_ROUTES = ["Bootstrap", "CreateAccount", "RecoverPassword"] as const satisfies readonly RouteName[];
export const DEVELOPMENT_ROUTES = ["DevHub", "DevGallery", "DevRouteProbe", "DevInvitation", "DevSignIn", "DevCreateAccount", "DevRecoverPassword", "DevSetupScenarios", "DevSetup"] as const satisfies readonly RouteName[];

/** Production always launches the root (bootstrap); development builds open the developer hub. */
export function initialRoute(isDev: boolean): RouteName {
  return isDev ? "DevHub" : "Bootstrap";
}

export function registeredRoutes(isDev: boolean): readonly RouteName[] {
  return isDev ? [...PRODUCTION_ROUTES, ...DEVELOPMENT_ROUTES] : PRODUCTION_ROUTES;
}

/**
 * Where an intake outcome leads. Invitation screens arrive with the joining milestone; until then the
 * invitation stays pending (production stays on the bootstrap) and development builds show it in the
 * invitation inspector. Invalid links also open the inspector in development so they can be exercised.
 */
export function routeForIntake(event: IntakeEvent, isDev: boolean): NavigationTarget | null {
  if (!isDev) return null;
  return { name: "DevInvitation" };
}

/** Depth limit for the development push probe, so repeated taps can't grow the stack without bound. */
export const MAX_PROBE_DEPTH = 8;

export function nextProbe(depth: number): NavigationTarget | null {
  return depth >= MAX_PROBE_DEPTH ? null : { name: "DevRouteProbe", params: { depth: depth + 1 } };
}
