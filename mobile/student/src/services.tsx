import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { randomUUID } from "expo-crypto";
import { Linking } from "react-native";

import { STUDENT_SCHEME } from "./appIdentity.ts";
import { ApiAcademiesService, type AcademiesService } from "./api/academies.ts";
import { ApiLessonAccessService, type LessonAccessService } from "./api/lessonAccess.ts";
import { ApiClient } from "./api/client.ts";
import { previewInvitation, type InvitationPreviewResult } from "./api/invitationPreview.ts";
import { ApiJoinService, type JoinService } from "./api/invitations.ts";
import { File } from "expo-file-system";
import { ApiWorkService, type WorkService } from "./api/work.ts";
import { ApiExamsService } from "./api/exams.ts";
import { createExamServices, type ExamServices } from "./features/exams/production.ts";
import { nativeFetch } from "./api/nativeFetch.ts";
import { PublicApiClient } from "./api/publicClient.ts";
import { ApiSetupService, type SetupService } from "./api/studentSetup.ts";
import { ApiStudentIdsService, type StudentIdsService } from "./api/studentIds.ts";
import { ApiLessonsService, type StudentLessonsService } from "./api/studentLessons.ts";
import { ApiPlaybackService, type PlaybackService } from "./api/studentPlayback.ts";
import { ApiStudentHomeService, type StudentHomeService } from "./api/studentHome.ts";
import { ProductionRegistrationService } from "./auth/productionRegistration.ts";
import type { RegistrationService } from "./auth/registration.ts";
import { SessionController } from "./auth/session.ts";
import { createSupabaseAuthority, secureItems } from "./auth/supabaseAuthority.ts";
import { transientAuthFactory } from "./auth/transientAuth.ts";
import { bundledConfiguration } from "./config.ts";
import type { EnvironmentResult } from "./environment.ts";
import { trustedInvitationHosts, type InvitationLink } from "./links/deepLinks.ts";
import { LinkIntake } from "./links/intake.ts";
import { PendingInvitationStore } from "./links/pendingInvitation.ts";
import type { Model } from "./core/model.ts";
import { AuthHandoff } from "./features/registration/handoff.ts";

/**
 * Process-wide infrastructure. Created once: it owns the only auth authority. Unconfigured builds get no
 * authority or API client and keep the bootstrap working without a backend.
 */
export type AppServices = Readonly<{
  configuration: EnvironmentResult;
  session: SessionController;
  /** `null` until public configuration exists. */
  api: ApiClient | null;
  /**
   * Credential-free transport for public endpoints (signup, recovery, signed-out invitation preview).
   * Never carries the student's token. `null` until public configuration exists.
   */
  publicApi: PublicApiClient | null;
  links: LinkIntake;
  /**
   * Account creation and password recovery over the public onboarding API and an isolated Supabase client
   * (docs/authentication.md#integration). `null` only in unconfigured builds, which offer neither flow.
   */
  registration: RegistrationService | null;
  /** Phone and notice hand-off between sign-in and the creation and recovery flows (memory only). */
  authHandoff: AuthHandoff;
  /**
   * Global student setup over the scoped bearer client (docs/setup.md). `null` until public configuration
   * exists (no account can be signed in then).
   */
  setup: SetupService | null;
  /**
   * Joining (docs/joining.md): the credential-free preview (never with the bearer, signed in or out) and the
   * bearer resolution and confirmation. `null` until public configuration exists.
   */
  invitations: InvitationServices | null;
  /**
   * The connected academies for the post-join handoff and Home's academy context (docs/home.md)
   * over the scoped bearer client. `null` until public configuration exists.
   */
  academies: AcademiesService | null;
  /**
   * The student's academy IDs (docs/id.md) over the scoped bearer client. Online only: read per visit,
   * never stored. `null` until public configuration exists.
   */
  studentIds: StudentIdsService | null;
  /**
   * The Lessons library, unit pages and lesson detail (docs/lessons.md, docs/unit-and-lesson.md) over the scoped
   * bearer client. Read per visit, never stored.
   * `null` until public configuration exists.
   */
  work: WorkService | null;
  /**
   * Exams (docs/exams.md): overview, explicit start/resume, answering with departures, receipt and gated review
   * over the scoped bearer client, with the on-device pending-answer journal and secure editor tokens (both
   * cleared on sign-out and account change). `null` until public configuration exists.
   */
  exams: ExamServices | null;
  lessons: StudentLessonsService | null;
  lessonAccess: LessonAccessService | null;
  /**
   * The lesson player (docs/player.md): material authorization and watch progress over the scoped bearer
   * client, and the student origin for the YouTube embed. `null` until public configuration exists.
   */
  playback: PlaybackServices | null;
  /**
   * The student Home read (docs/home.md#content): Continue learning, next class, Today, My records, the
   * preferred name and unread count, over the scoped bearer client. `null` until public configuration exists.
   */
  home: StudentHomeService | null;
}>;

export type PlaybackServices = Readonly<{ service: PlaybackService; youtubeOrigin: string }>;

export type InvitationPreviewer = (invitation: InvitationLink, signal?: AbortSignal) => Promise<InvitationPreviewResult>;

export type InvitationServices = Readonly<{
  preview: InvitationPreviewer;
  join: JoinService;
  /** The configured student origin, for the public booking form of a first-time booking. */
  origin: string;
}>;

let shared: AppServices | null = null;

export function appServices(): AppServices {
  if (shared) return shared;
  const configuration = bundledConfiguration();
  const authority = configuration.status === "configured" ? createSupabaseAuthority(configuration.configuration) : null;
  const session = new SessionController(authority);
  const api =
    authority && configuration.status === "configured"
      ? new ApiClient({
          origin: configuration.configuration.apiOrigin,
          auth: authority,
          fetch: nativeFetch,
          newId: randomUUID,
          onUnauthenticated: (scope) => void session.signOutFrom(scope),
        })
      : null;
  const publicApi =
    configuration.status === "configured"
      ? new PublicApiClient({ origin: configuration.configuration.apiOrigin, fetch: nativeFetch, newId: randomUUID })
      : null;
  const registration: RegistrationService | null =
    publicApi && configuration.status === "configured"
      ? new ProductionRegistrationService({
          api: publicApi,
          transientAuth: transientAuthFactory(configuration.configuration, randomUUID),
          newId: randomUUID,
        })
      : null;
  const academies = api ? new ApiAcademiesService(api) : null;
  const studentIds = api ? new ApiStudentIdsService(api) : null;
  const work = api && configuration.status === "configured" ? new ApiWorkService(api, async (url, file, signal) => {
    if (new URL(url).origin !== new URL(configuration.configuration.supabaseUrl).origin || signal.aborted) throw Error();
    const bytes = await new File(file.uri).arrayBuffer();
    if (bytes.byteLength !== file.size || signal.aborted) throw Error();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort);
    const timer = setTimeout(abort, 60000);
    try {
      const response = await nativeFetch(url, { method: "PUT", signal: controller.signal, body: bytes, headers: { "Content-Type": file.mime, "x-upsert": "false" } });
      if (!response.ok || response.redirected) throw Error();
    } finally { clearTimeout(timer); signal.removeEventListener("abort", abort); }
  }) : null;
  const exams = api ? createExamServices(new ApiExamsService(api), secureItems) : null;
  if (exams) session.onAccountEnd(() => exams.clearDevice());
  const lessons = api ? new ApiLessonsService(api) : null;
  const playback: PlaybackServices | null =
    api && configuration.status === "configured" ? { service: new ApiPlaybackService(api), youtubeOrigin: configuration.configuration.apiOrigin } : null;
  const lessonAccess = api ? new ApiLessonAccessService(api) : null;
  const home = api ? new ApiStudentHomeService(api) : null;
  const setup = api && authority ? new ApiSetupService({ api, accessToken: () => authority.accessToken(false) }) : null;
  const invitations: InvitationServices | null =
    api && publicApi && configuration.status === "configured"
      ? {
          preview: (invitation, signal) => previewInvitation(publicApi, invitation, signal),
          join: new ApiJoinService(api),
          origin: configuration.configuration.apiOrigin,
        }
      : null;
  // Pasted and scanned HTTPS links are trusted only on the configured student origin.
  const links = new LinkIntake(new PendingInvitationStore(secureItems), {
    scheme: STUDENT_SCHEME,
    trustedHosts: configuration.status === "configured" ? trustedInvitationHosts(configuration.configuration.apiOrigin) : [],
  });
  void session.restore();
  void links.start(Linking);
  shared = Object.freeze({ configuration, session, api, publicApi, links, registration, authHandoff: new AuthHandoff(), setup, invitations, academies, studentIds, work, exams, lessons, lessonAccess, home, playback });
  return shared;
}

const ServicesContext = createContext<AppServices | null>(null);

export function ServicesProvider({ services, children }: { services: AppServices; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("useServices must be used inside ServicesProvider");
  return services;
}

/** Re-renders when `model` changes. */
export function useModel<M extends Model>(model: M): M {
  useSyncExternalStore(model.subscribe, () => model.version);
  return model;
}
