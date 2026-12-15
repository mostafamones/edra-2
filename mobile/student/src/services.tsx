import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { randomUUID } from "expo-crypto";
import { Linking } from "react-native";

import { STUDENT_SCHEME } from "./appIdentity.ts";
import { ApiClient } from "./api/client.ts";
import { nativeFetch } from "./api/nativeFetch.ts";
import { PublicApiClient } from "./api/publicClient.ts";
import { ApiSetupService, type SetupService } from "./api/studentSetup.ts";
import { ProductionRegistrationService } from "./auth/productionRegistration.ts";
import type { RegistrationService } from "./auth/registration.ts";
import { SessionController } from "./auth/session.ts";
import { createSupabaseAuthority, secureItems } from "./auth/supabaseAuthority.ts";
import { transientAuthFactory } from "./auth/transientAuth.ts";
import { bundledConfiguration } from "./config.ts";
import type { EnvironmentResult } from "./environment.ts";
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
  const setup = api && authority ? new ApiSetupService({ api, accessToken: () => authority.accessToken(false) }) : null;
  const links = new LinkIntake(new PendingInvitationStore(secureItems), { scheme: STUDENT_SCHEME });
  void session.restore();
  void links.start(Linking);
  shared = Object.freeze({ configuration, session, api, publicApi, links, registration, authHandoff: new AuthHandoff(), setup });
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
