import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { randomUUID } from "expo-crypto";
import { Linking } from "react-native";

import { STUDENT_SCHEME } from "./appIdentity.ts";
import { ApiClient } from "./api/client.ts";
import type { RegistrationService } from "./auth/registration.ts";
import { SessionController } from "./auth/session.ts";
import { createSupabaseAuthority, secureItems } from "./auth/supabaseAuthority.ts";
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
  links: LinkIntake;
  /**
   * Account creation and password recovery through the trusted web service. `null` until the native
   * transport for those contracts is bound (see docs/authentication.md#integration); while it is, sign-in
   * offers neither flow and production stays on sign-in only.
   */
  registration: RegistrationService | null;
  /** Phone and notice hand-off between sign-in and the creation and recovery flows (memory only). */
  authHandoff: AuthHandoff;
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
          fetch: (url, init) => fetch(url, init),
          newId: randomUUID,
          onUnauthenticated: (scope) => void session.signOutFrom(scope),
        })
      : null;
  const links = new LinkIntake(new PendingInvitationStore(secureItems), { scheme: STUDENT_SCHEME });
  void session.restore();
  void links.start(Linking);
  // No trusted registration transport exists yet; bind it here once the web contracts are deployed.
  const registration: RegistrationService | null = null;
  shared = Object.freeze({ configuration, session, api, links, registration, authHandoff: new AuthHandoff() });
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
