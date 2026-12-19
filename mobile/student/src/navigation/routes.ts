import type { PreviewAccessScenario, PreviewIdScenario, PreviewJoinScenario, PreviewLessonsScenario, PreviewNotificationsScenario, PreviewPlayerScenario, PreviewProfileScenario, PreviewSearchScenario, PreviewSetupScenario } from "../dev/samples.ts";
import type { IntakeEvent } from "../links/intake.ts";

/**
 * Typed root stack. Route params carry identifiers only, never tokens or account data: secrets stay in the
 * secure stores, and screens re-read authority-checked state when they mount.
 */
export type RootStackParamList = {
  /**
   * Production root: session restore status, sign-in, student setup, joining, empty Home or Home in the native
   * tab shell (`RootScreen`). Focused flows (account creation, recovery, the scanner) are pushed above it and
   * hide the tab bar.
   */
  Bootstrap: undefined;
  /**
   * Account creation and password recovery, pushed above `Bootstrap` while signed out. Reachable only when
   * a registration service is bound. No params: the phone hand-off lives in memory (`AuthHandoff`).
   */
  CreateAccount: undefined;
  RecoverPassword: undefined;
  /**
   * Full-screen QR scanner for academy invitations. No params: a recognised invitation becomes the pending
   * one in `LinkIntake` and the root shows its preview.
   */
  ScanInvitation: undefined;
  /**
   * The student ID, a focused flow above Home (no tab bar). `academyId`: the academy selected on Home, or
   * `null` (All academies) for the first available ID. An identifier only; the IDs are read on open.
   */
  StudentId: { academyId: string | null };
  /**
   * Focused Profile & Settings stack above Home (including empty Home), hiding the tab bar.
   * No params: bound to the active `AccountScope` and re-reads account state on open.
   */
  Profile: undefined;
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
  DevCamera: undefined;
  DevJoinScenarios: undefined;
  /** A preview scenario id from `PREVIEW_JOIN.scenarios`; no account data or tokens. */
  DevJoin: { scenario: PreviewJoinScenario };
  DevStudentIdScenarios: undefined;
  /** A preview scenario id from `PREVIEW_ID.scenarios`; no account data. */
  DevStudentId: { scenario: PreviewIdScenario; academyId?: string | null };
  DevLessonsScenarios: undefined;
  /** A preview scenario id from `PREVIEW_LESSONS.scenarios`; no account data. */
  DevLessons: { scenario: PreviewLessonsScenario };
  DevPlayerScenarios: undefined;
  /** A preview scenario id from `PREVIEW_PLAYER.scenarios`; no account data or credentials. */
  DevPlayer: { scenario: PreviewPlayerScenario };
  DevLessonAccessScenarios: undefined;
  /** A preview scenario id from `PREVIEW_ACCESS.scenarios`; no account data. */
  DevLessonAccess: { scenario: PreviewAccessScenario };
  DevProfileScenarios: undefined;
  /** A preview scenario id from `PREVIEW_PROFILE.scenarios`; no account data. */
  DevProfile: { scenario: PreviewProfileScenario };
  DevNotificationsScenarios: undefined;
  /** A preview scenario id from `PREVIEW_NOTIFICATIONS.scenarios`; no account data. */
  DevNotifications: { scenario: PreviewNotificationsScenario };
  DevSearchScenarios: undefined;
  /** A preview scenario id from `PREVIEW_SEARCH.scenarios`; no account data. */
  DevSearch: { scenario: PreviewSearchScenario };
};

export type RouteName = keyof RootStackParamList;

export type NavigationTarget = { [K in RouteName]: undefined extends RootStackParamList[K]
  ? { name: K; params?: RootStackParamList[K] }
  : { name: K; params: RootStackParamList[K] } }[RouteName];

export const PRODUCTION_ROUTES = ["Bootstrap", "CreateAccount", "RecoverPassword", "ScanInvitation", "StudentId", "Profile"] as const satisfies readonly RouteName[];
export const DEVELOPMENT_ROUTES = ["DevHub", "DevGallery", "DevRouteProbe", "DevInvitation", "DevSignIn", "DevCreateAccount", "DevRecoverPassword", "DevSetupScenarios", "DevSetup", "DevCamera", "DevJoinScenarios", "DevJoin", "DevStudentIdScenarios", "DevStudentId", "DevLessonsScenarios", "DevLessons", "DevPlayerScenarios", "DevPlayer", "DevLessonAccessScenarios", "DevLessonAccess", "DevProfileScenarios", "DevProfile", "DevNotificationsScenarios", "DevNotifications", "DevSearchScenarios", "DevSearch"] as const satisfies readonly RouteName[];

/** Production always launches the root (bootstrap); development builds open the developer hub. */
export function initialRoute(isDev: boolean): RouteName {
  return isDev ? "DevHub" : "Bootstrap";
}

export function registeredRoutes(isDev: boolean): readonly RouteName[] {
  return isDev ? [...PRODUCTION_ROUTES, ...DEVELOPMENT_ROUTES] : PRODUCTION_ROUTES;
}

/**
 * Where an intake outcome leads. Production never navigates: the root renders the pending invitation's
 * preview or joining wherever the student returns to it, so an open account creation, recovery or scan is
 * never interrupted. Development builds open the invitation inspector for outcomes received on the hub.
 */
export function routeForIntake(event: IntakeEvent, isDev: boolean, current?: RouteName): NavigationTarget | null {
  if (event.type === "destination") return null;
  // In development, only links fed from the hub open the inspector; the production flow and scanner keep their place.
  if (!isDev || (current !== undefined && current !== "DevHub")) return null;
  return { name: "DevInvitation" };
}

/** Depth limit for the development push probe, so repeated taps can't grow the stack without bound. */
export const MAX_PROBE_DEPTH = 8;

export function nextProbe(depth: number): NavigationTarget | null {
  return depth >= MAX_PROBE_DEPTH ? null : { name: "DevRouteProbe", params: { depth: depth + 1 } };
}
